import { Component, OnInit, OnDestroy, ChangeDetectorRef, NgZone } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormBuilder, FormGroup, Validators, ReactiveFormsModule } from '@angular/forms';
import { Router, RouterModule, ActivatedRoute } from '@angular/router';
import { MatSnackBar } from '@angular/material/snack-bar';
import { FirebaseAuthService } from '../../services/firebase-auth.service';
import { AnalyticsService } from '../../services/analytics.service';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatCardModule } from '@angular/material/card';
import { MatDividerModule } from '@angular/material/divider';
import { Subscription, interval, filter } from 'rxjs';
import { take } from 'rxjs/operators';

// Define the type for active features
type ActiveFeature = 'tafsir' | 'dua-search' | 'dua-insights';

@Component({
  selector: 'app-login',
  templateUrl: './login.component.html',
  styleUrls: ['./login.component.scss'],
  standalone: true,
  imports: [
    CommonModule,
    ReactiveFormsModule,
    RouterModule,
    MatFormFieldModule,
    MatInputModule,
    MatButtonModule,
    MatIconModule,
    MatProgressSpinnerModule,
    MatCardModule,
    MatDividerModule
  ]
})
export class LoginComponent implements OnInit, OnDestroy {
  loginForm: FormGroup;
  isLoading = false;
  hidePassword = true;
  private authSubscription?: Subscription;
  private autoRotateInterval: any; // Using 'any' for interval ID compatibility
  private isDestroyed = false; // Flag to prevent operations after destroy
  activeFeature: ActiveFeature = 'tafsir';
  private featureRotationInterval: Subscription | null = null;
  private returnUrl: string | null = null;
  private loginIntent: string | null = null; // Store the intent
  private routeSub?: Subscription; // Re-added for queryParams subscription

  constructor(
    
    private fb: FormBuilder,
    private authService: FirebaseAuthService,
    private router: Router,
    private snackBar: MatSnackBar,
    private route: ActivatedRoute,
    private cdr: ChangeDetectorRef,
    private zone: NgZone,
    private analytics: AnalyticsService
  ) {
    this.loginForm = this.fb.group({
      email: ['', [Validators.required, Validators.email]],
      password: ['', [Validators.required, Validators.minLength(6)]]
    });
  }

  ngOnInit(): void {
    this.captureReturnUrl(this.route.snapshot.queryParams['returnUrl']);
    this.loginIntent = localStorage.getItem('signupIntent') || this.route.snapshot.queryParams['intent'] || null;

    this.routeSub = this.route.queryParams.pipe(take(1)).subscribe(params => {
        this.captureReturnUrl(params['returnUrl']);

        const storedIntent = localStorage.getItem('signupIntent');
        if (storedIntent) {
            this.loginIntent = storedIntent;
        } else if (params['intent']) {
            this.loginIntent = params['intent'];
        }
    });

    void this.redirectIfAlreadyAuthenticated();

    // Start other initializations like auto-rotate
    this.startAutoRotate();
  }

  ngOnDestroy(): void {
    this.isDestroyed = true; // Set flag first
    if (this.authSubscription) {
      this.authSubscription.unsubscribe();
    }
    this.stopAutoRotate();
    this.routeSub?.unsubscribe(); // Unsubscribe from queryParams
  }

  // Helper function to handle navigation after successful login
  private async navigateOnLoginSuccess(): Promise<void> {
    try {
      // Wait for auth and user state confirmation
      await this.authService.waitForAuthReady();
      await new Promise<void>((resolve, reject) => {
        const sub = this.authService.user$.pipe(
          filter(user => !!user), // Ensure user object is not null
          take(1)
        ).subscribe({
          next: (user) => { resolve(); },
          error: (err) => reject(err),
          complete: () => { /* Optional: handle completion */ }
        });
        // Add timeout for safety
        setTimeout(() => {
          if (!sub.closed) {
            sub.unsubscribe();
            reject(new Error('Timeout waiting for user state confirmation post-login'));
          }
        }, 10000); // 10-second timeout
      });

      localStorage.removeItem('signupIntent');

      const targetUrl = this.getPostAuthRedirectUrl();
      this.zone.run(() => {
        this.router.navigateByUrl(targetUrl).catch(() => {
          this.router.navigate(['/home']);
        });
      });

    } catch (error) {
      // console.error('[LoginComponent] Error during post-login navigation setup:', error);
      this.snackBar.open('Login successful, but redirect failed. Please navigate manually.', 'Close', { duration: 5000 });
      this.zone.run(() => this.router.navigate(['/home'])); // Fallback on error
    } finally {
      // Ensure isLoading is turned off regardless of success/error
      if (this.isLoading) {
         this.zone.run(() => { this.isLoading = false; this.cdr.markForCheck(); });
      }
    }
  }

  onSubmit(): void {
    if (this.loginForm.valid && !this.isLoading) {
      this.isLoading = true;
      const { email, password } = this.loginForm.value;

      this.authService.signInWithEmailAndPassword(email, password)
        .then(async () => { // Make the success handler async
          this.analytics.trackLogin('email');
          this.snackBar.open('Login successful!', 'Close', { duration: 3000 });
          await this.navigateOnLoginSuccess(); // Wait for navigation logic
        })
        .catch(error => {
          // Error handling remains the same
          let errorMessage = 'An error occurred during sign in';
          if (error.code === 'auth/user-not-found' || error.code === 'auth/wrong-password' || error.code === 'auth/invalid-credential') {
            errorMessage = 'Invalid email or password';
          } else if (error.code === 'auth/user-disabled') {
            errorMessage = 'This account has been disabled';
          } else if (error.code === 'auth/too-many-requests') {
            errorMessage = 'Too many unsuccessful login attempts. Please try again later';
          }
          this.snackBar.open(errorMessage, 'Close', {
            duration: 5000,
            panelClass: ['error-snackbar']
          });
           this.zone.run(() => { this.isLoading = false; }); // Turn off loading on error
        });
    }
  }

  loginWithGoogle(): void {
    if (this.isLoading) {
      //console.log('[LoginComponent] loginWithGoogle called while already loading. Aborting.');
      return;
    }
    //console.log('[LoginComponent] loginWithGoogle initiated.'); // Log start
    this.isLoading = true;
    this.cdr.markForCheck(); // Update UI for loading state

    // Both of these have to be in storage before control leaves the page: the
    // redirect flow destroys this component and rebuilds the app on return.
    const intentToStore = this.loginIntent || localStorage.getItem('signupIntent');
    if (intentToStore) {
      localStorage.setItem('signupIntent', intentToStore);
      // //console.log(`[LoginComponent loginWithGoogle] Stored intent: ${intentToStore}`);
    }
    if (this.returnUrl && !localStorage.getItem('redirectUrl')) {
      localStorage.setItem('redirectUrl', this.returnUrl);
    }

    // Run the Firebase call outside Angular zone
    this.zone.runOutsideAngular(() => {
      this.authService.signInWithGoogle()
        .then(outcome => {
          // Bring the result handling back into the Angular zone
          this.zone.run(async () => {
            if (outcome.method === 'redirect') {
              // The browser is navigating to Google. Keep the spinner up and let
              // FirebaseAuthService finish the sign-in on the way back.
              return;
            }
            const credential = outcome.credential;
            if (credential && credential.user) {
              this.analytics.trackLogin('google');
              this.snackBar.open('Login successful!', 'Close', { duration: 3000 });
              await this.navigateOnLoginSuccess(); // Wait for navigation logic
            } else {
              // Handle case where credential or user is missing (shouldn't happen often)
              localStorage.removeItem('signupIntent'); // Clear intent on unexpected issue
              console.warn('[LoginComponent] Google Sign-In succeeded but credential/user missing in result.');
              this.snackBar.open('Login successful, but encountered an issue. Redirecting home.', 'Close', { duration: 5000 });
              this.router.navigate(['/home']);
            }
          });
        })
        .catch(error => {
          // Bring error handling back into the Angular zone
          this.zone.run(() => {
            localStorage.removeItem('signupIntent'); // Clear intent on error
            console.error('[LoginComponent] signInWithGoogle failed:', error);
            this.isLoading = false;
            if (!LoginComponent.isUserCancellation(error?.code)) {
              this.snackBar.open('Google login failed. Please try again.', 'Close', {
                  duration: 5000,
                  panelClass: ['error-snackbar']
              });
            }
            this.cdr.markForCheck(); // Update UI
          });
        });
    });
       // No finally block here, handle isLoading in then/catch inside the zone
  }

  private static isUserCancellation(code?: string): boolean {
    return code === 'auth/popup-closed-by-user'
      || code === 'auth/cancelled-popup-request'
      || code === 'auth/user-cancelled'
      || code === 'auth/redirect-cancelled-by-user';
  }

  private isSafeInternalUrl(url: string): boolean {
    return url.startsWith('/') && !url.startsWith('//');
  }

  private captureReturnUrl(queryReturnUrl: unknown): void {
    if (typeof queryReturnUrl === 'string' && this.isSafeInternalUrl(queryReturnUrl)) {
      this.returnUrl = queryReturnUrl;
      localStorage.setItem('redirectUrl', this.returnUrl);
    }
  }

  private getPostAuthRedirectUrl(): string {
    if (this.loginIntent === 'start_trial') {
      return '/subscription?initiateCheckout=true';
    }
    const intended = this.returnUrl || localStorage.getItem('redirectUrl');
    if (intended && this.isSafeInternalUrl(intended)) {
      return intended;
    }
    return '/home';
  }

  private async redirectIfAlreadyAuthenticated(): Promise<void> {
    try {
      await this.authService.waitForAuthReady();
      this.authSubscription = this.authService.user$.pipe(take(1)).subscribe(user => {
        if (user && !this.isDestroyed) {
          this.zone.run(() => this.router.navigateByUrl(this.getPostAuthRedirectUrl()));
        }
      });
    } catch {
      // Stay on the login page if auth state cannot be confirmed.
    }
  }

  private startAutoRotate() {
    if (this.isDestroyed) return;

    this.stopAutoRotate(); // Clear any existing interval

    this.autoRotateInterval = setInterval(() => {
      if (this.isDestroyed) {
        this.stopAutoRotate();
        return;
      }

      try {
        const features: ActiveFeature[] = ['tafsir', 'dua-search', 'dua-insights'];
        const currentIndex = features.indexOf(this.activeFeature);
        const nextIndex = (currentIndex + 1) % features.length;
        this.activeFeature = features[nextIndex];
        // Use detectChanges() for more robust change detection triggering
        if (!this.isDestroyed) { // Use the existing component flag
            this.cdr.detectChanges();
        }
      } catch (error) {
        console.error('Error during auto-rotation:', error);
        this.stopAutoRotate();
      }
    }, 6000); // Rotate every 6 seconds
  }

  private stopAutoRotate() {
    if (this.autoRotateInterval) {
      clearInterval(this.autoRotateInterval);
      this.autoRotateInterval = null;
    }
  }

  showFeature(feature: ActiveFeature) {
    if (this.isDestroyed) return;

    this.stopAutoRotate();
    this.activeFeature = feature;
    // Use detectChanges() for more robust change detection triggering
    this.cdr.detectChanges();
    this.startAutoRotate(); // Restart timer after manual selection
  }

  goToSignup(): void {
    this.router.navigate(['/auth/signup'], { queryParamsHandling: 'preserve' }); // Preserve intent
  }

  goToForgotPassword(): void {
    this.router.navigate(['/auth/forgot-password']);
  }
} 