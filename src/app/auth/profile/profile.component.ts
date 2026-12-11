import { Component, OnInit, OnDestroy, ChangeDetectorRef, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormBuilder, FormGroup, Validators, ReactiveFormsModule } from '@angular/forms';
import { Router, RouterModule } from '@angular/router';
import { FirebaseAuthService, AppUser, UserPreferences } from '../../services/firebase-auth.service';
import { MatSnackBar } from '@angular/material/snack-bar';
import { Subscription, forkJoin, of, take, timeout, catchError, finalize, retry, from, filter, tap, switchMap, takeUntil, debounceTime, Subject, firstValueFrom } from 'rxjs';
import { map } from 'rxjs/operators';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSnackBarModule } from '@angular/material/snack-bar';
import { MatCardModule } from '@angular/material/card';
import { MatDividerModule } from '@angular/material/divider';
import { MatListModule } from '@angular/material/list';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { MatSliderModule } from '@angular/material/slider';
import { MatSelectModule } from '@angular/material/select';
import { MatTabsModule, MatTabChangeEvent } from '@angular/material/tabs';
import { MatTooltipModule } from '@angular/material/tooltip';
import { QuranService, Reciter } from '../../services/quran.service';
import { ReadingHistory, ReadingHistoryResponse } from '../../interfaces/reading-history.interface';
import { UsageComponent } from '../../components/usage/usage.component';
import { StripeService } from '../../services/stripe.service';
import { SubscriptionStatus } from '../../interfaces/subscription-status.interface';
import { ApiService } from '../../services/api.service';
import { PreferencesService } from '../../services/preferences.service';
import { MatDialog } from '@angular/material/dialog';
import { DatePipe } from '@angular/common';
import { ConfirmDialogComponent } from '../../components/confirm-dialog/confirm-dialog.component';
import { DeleteConfirmationDialogComponent } from '../../components/dialogs/delete-confirmation-dialog/delete-confirmation-dialog.component';
import { SubscriptionService } from '../../services/subscription.service';
import { TimeoutError } from 'rxjs';
import { Observable } from 'rxjs';
import { HttpErrorResponse } from '@angular/common/http';
import { environment } from '../../../environments/environment';
import { HttpClient } from '@angular/common/http';
import { ThemeService, Theme } from '../../services/theme.service';
import { ListeningHistoryService, ListeningSequence } from '../../services/listening-history.service';

// Keep local Translation interface
interface Translation {
  id: string;
  name: string;
}

// Removed local UserPreferences interface

@Component({
  selector: 'app-profile',
  templateUrl: './profile.component.html',
  styleUrls: ['./profile.component.scss'],
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    CommonModule,
    ReactiveFormsModule,
    RouterModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatIconModule,
    MatProgressSpinnerModule,
    MatSnackBarModule,
    MatCardModule,
    MatDividerModule,
    MatListModule,
    MatSlideToggleModule,
    MatSliderModule,
    MatSelectModule,
    MatTabsModule,
    MatTooltipModule,
    UsageComponent
  ],
  providers: [
    DatePipe
  ]
})
export class ProfileComponent implements OnInit, OnDestroy {
  profileForm!: FormGroup;
  passwordForm!: FormGroup;
  preferencesForm!: FormGroup;
  user: AppUser | null = null;
  isLoading = true;
  isChangingPassword = false;
  isSavingPrefs = false;
  hideCurrentPassword = true;
  hideNewPassword = true;
  hideConfirmPassword = true;
  isDeletingAccount = false;
  isCancellingSubscription = false;
  subscriptionStatus: { plan: string; status: string; currentPeriodEnd?: Date | null } | null = null;
  historyLoading: boolean = false;
  historyLoadingError: string | null = null;
  
  // Quran preferences
  reciters: Reciter[] = [];
  translations: Translation[] = [];
  translationBookmarks: string[] = [];
  mushafBookmarks: string[] = [];
  readingHistory: ReadingHistory[] = [];
  translationHistory: ReadingHistory[] = [];
  mushafHistory: ReadingHistory[] = [];
  listeningSequences: ListeningSequence[] = [];
  listeningTotalMs = 0;
  listeningPlayCount = 0;
  expandedListeningId: string | null = null;
  readonly formatDuration = ListeningHistoryService.formatDuration;
  
  // Cache flags to prevent redundant API calls
  private preferencesLoaded = false;
  private historyLoaded = false;
  private bookmarksLoaded = false;
  private recitersLoaded = false;
  private translationsLoaded = false;
  
  private subscriptions: Subscription[] = [];
  private lastSaveTime: number = 0;

  // Add preferences property in class
  private preferences: UserPreferences | null = null;

  private userSub?: Subscription;
  private destroy$ = new Subject<void>();
  private initialFormValues: any = {}; // Store initial values to check for changes
  error: string | null = null; // Declare the error property
  private themeSubscription?: Subscription; // Add subscription property for cleanup

  constructor(
    private fb: FormBuilder,
    private authService: FirebaseAuthService,
    private quranService: QuranService,
    private router: Router,
    private snackBar: MatSnackBar,
    private stripeService: StripeService,
    private apiService: ApiService,
    private preferencesService: PreferencesService,
    private dialog: MatDialog,
    private datePipe: DatePipe,
    private subscriptionService: SubscriptionService,
    private cdr: ChangeDetectorRef,
    private http: HttpClient,
    public themeService: ThemeService,
    public listening: ListeningHistoryService
  ) {
    this.initializeForms(null, null, 24);

    // *** Subscribe to history updates ***
    this.authService.history$.pipe(
      takeUntil(this.destroy$)
    ).subscribe(history => {
      // Update the main history array first
      this.readingHistory = [...(history ?? [])];
      this.historyLoading = false; 
      this.historyLoadingError = null;
      // Call filterHistory IMMEDIATELY after updating readingHistory
      this.filterHistory(this.readingHistory);
      // *** Force immediate change detection AFTER filtering ***
      this.cdr.markForCheck(); 
    });
    // *** End history subscription ***
  }

  clearCache() {
    try {
      this.quranService.clearCache();
      this.snackBar.open('Cache cleared successfully.', 'Close', { duration: 3000 });
    } catch (error) {
      this.snackBar.open('Failed to clear cache.', 'Close', { duration: 3000 });
      console.error('Error clearing cache:', error);
    }
  }

  private clearMockData() {
    // Clear all mock data from localStorage and sessionStorage
    const keysToRemove = [
      'bookmarks',
      'quran_bookmarks',
      'reading_history',
      'history_cache',
      'quranPreferences',
      'quran_selected_translation',
      'quran_selected_reciter',
      'quran_font_size',
      'quran_reader_state',
      'quran_last_read',
      'quran_history',
      'quran_user_bookmarks',
      'quran_mock_data',
      'quran_cache',
      'user_preferences',
      'user_bookmarks',
      'user_history',
      'last_read_verse',
      'last_read_surah'
    ];

    // Clear all mock data
    keysToRemove.forEach(key => {
      localStorage.removeItem(key);
      sessionStorage.removeItem(key);
    });

    // Also clear any keys that start with these prefixes
    const prefixesToClear = ['quran_', 'user_', 'reading_', 'bookmark_', 'history_'];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && prefixesToClear.some(prefix => key.startsWith(prefix))) {
        localStorage.removeItem(key);
      }
    }
  }

  private loadCachedPreferences() {
    try {
      const cachedPrefs = localStorage.getItem('quranReaderPreferences');
      let reciterId = null;
      let translationId = null;
      let fontSize = 24;

      if (cachedPrefs) {
        const prefs = JSON.parse(cachedPrefs);
        
        if (prefs.reciterId && this.quranService.reciters.some(r => r.id === prefs.reciterId)) {
          reciterId = prefs.reciterId;
        }
        if (prefs.translationId) {
          translationId = prefs.translationId;
        }
        if (prefs.fontSize) {
          fontSize = prefs.fontSize;
        }
      }

      // Initialize forms with loaded preferences
      this.initializeForms(reciterId, translationId, fontSize);
      
    } catch (error) {
      // Initialize forms with default values if there's an error
      this.initializeForms(null, null, 24);
    }
  }

  private initializeForms(reciterId: number | null, translationId: string | null, fontSize: number) {
    // Initialize profile form
    this.profileForm = this.fb.group({
      firstName: ['', Validators.required],
      lastName: ['', Validators.required],
      email: [{ value: '', disabled: true }, [Validators.required, Validators.email]] // Email likely shouldn't be editable here
    });

    this.passwordForm = this.fb.group({
      currentPassword: ['', [Validators.required]],
      newPassword: ['', [Validators.required, Validators.minLength(6)]],
      confirmPassword: ['', [Validators.required]]
    }, { validator: this.checkPasswords });

    // If no reciter is set, use the first available reciter
    if (!reciterId && this.reciters.length > 0) {
      reciterId = this.reciters[0].id;
    }

    // If no translation is set, use the first available translation
    if (!translationId && this.translations.length > 0) {
      translationId = this.translations[0].id;
    }

    // Create preferences form
    this.preferencesForm = this.fb.group({
      selectedReciter: [reciterId, [Validators.required, Validators.min(1), Validators.max(this.reciters?.length || 1)]],
      selectedTranslation: [translationId, Validators.required],
      fontSize: [fontSize, [Validators.required, Validators.min(14), Validators.max(36)]],
      selectedTafsir: [''],
      arabicFont: ['uthmani'],
      showWordByWord: [true],
      isMushafView: [false],
      isDoublePageView: [false],
    });
  }

  ngOnInit(): void {
    this.isLoading = true;
    this.error = null; // Reset error on init
    this.refreshListeningHistory();

    this.userSub = this.authService.user$.pipe(
      take(1), // Take the first emitted value (could be null initially)
      switchMap(user => {
        if (!user) {
          // Handle user not found case directly
          this.isLoading = false;
          this.error = 'User not found. Please log in again.';
          console.warn('[Profile] User is null or undefined in user$ stream.');
          this.cdr.markForCheck();
          // Optionally navigate to login here if needed
          // this.router.navigate(['/auth/login']);
          return of(null); // End this path of the stream
        } else {
          // User found, proceed with loading data
          this.user = user as AppUser; // Assign the AppUser
          this.loadOtherUserData(this.user.id); // Load other data
          return of(user); // Pass the user down the stream if needed elsewhere
        }
      }),
      catchError(err => {
        // Handle errors fetching user OR loading other data
        this.isLoading = false;
        this.error = 'Failed to load profile data. Please try again.';
        console.error('[Profile] Error in user$ stream or loadOtherUserData:', err);
        this.cdr.markForCheck();
        return of(null); // Complete the observable chain on error
      }),
      takeUntil(this.destroy$)
    ).subscribe(
      // Optional: Add a next handler if you need to do something after successful load
      // next: (loadedUser) => { if (loadedUser) { console.log('[Profile] User data loaded successfully'); } }
    );

    // Subscribe to theme changes
    this.themeSubscription = this.themeService.currentTheme$.pipe(
      takeUntil(this.destroy$)
    ).subscribe(() => {
      this.cdr.markForCheck(); // Trigger change detection on theme change
    });
  }

  ngOnDestroy(): void {
    this.subscriptions.forEach(sub => sub.unsubscribe());
    this.userSub?.unsubscribe();
    this.destroy$.next(); // Signal completion for takeUntil
    this.destroy$.complete();
    // No need to unsubscribe themeSubscription due to takeUntil
  }

  // Custom validator to check if passwords match
  checkPasswords(group: FormGroup) {
    const password = group.get('newPassword')?.value;
    const confirmPassword = group.get('confirmPassword')?.value;
    
    return password === confirmPassword ? null : { notMatching: true };
  }

  async updateProfile(): Promise<void> {
    if (this.profileForm.invalid) {
      return;
    }

    this.isLoading = true;
    const { firstName, lastName } = this.profileForm.value;
    const displayName = `${firstName} ${lastName}`;

    try {
      await this.authService.updateUserProfile({ displayName });
      this.snackBar.open('Profile updated successfully!', 'Close', {
        duration: 3000,
        horizontalPosition: 'center',
        verticalPosition: 'bottom'
      });
    } catch (error) {
      this.snackBar.open('Failed to update profile. Please try again.', 'Close', {
        duration: 5000,
        horizontalPosition: 'center',
        verticalPosition: 'bottom'
      });
    } finally {
      this.isLoading = false;
    }
  }

  async changePassword(): Promise<void> {
    if (this.passwordForm.invalid) {
      return;
    }

    this.isChangingPassword = true;
    const { currentPassword, newPassword } = this.passwordForm.value;

    try {
      await this.authService.changePassword(currentPassword, newPassword);
      this.snackBar.open('Password changed successfully!', 'Close', {
        duration: 3000,
        horizontalPosition: 'center',
        verticalPosition: 'bottom'
      });
      this.passwordForm.reset();
    } catch (error: any) {
      let errorMessage = 'Failed to change password. Please try again.';
      
      if (error.code === 'auth/wrong-password') {
        errorMessage = 'Current password is incorrect.';
      }
      
      this.snackBar.open(errorMessage, 'Close', {
        duration: 5000,
        horizontalPosition: 'center',
        verticalPosition: 'bottom'
      });
    } finally {
      this.isChangingPassword = false;
    }
  }
  
  async savePreferences(): Promise<void> {
    if (!this.preferencesForm.valid) { 
        this.snackBar.open('Please correct the errors in the preferences form.', 'Close', { duration: 3000 });
        return;
    }
    this.isSavingPrefs = true;
    const currentValues = this.preferencesForm.value;
    const changesToSave: Partial<UserPreferences> = {};
    let hasChanges = false;

    Object.keys(currentValues).forEach(key => {
      const prefKey = key as keyof UserPreferences; // Cast key
      if (currentValues[prefKey] !== this.initialFormValues[prefKey]) {
        changesToSave[prefKey] = currentValues[prefKey]; // Use casted key
        hasChanges = true;
      }
    });

    if (!hasChanges) {
      this.snackBar.open('No changes to save.', 'Close', { duration: 3000 });
            this.isSavingPrefs = false;
            return;
        }
        
    this.authService.saveUserPreferences(changesToSave)
      .then((savedPrefs: Partial<UserPreferences>) => {
        this.initialFormValues = this.preferencesForm.value; // Update initial values after successful save
        this.snackBar.open('Preferences saved successfully!', 'Close', { duration: 3000 });
        this.isSavingPrefs = false;
        this.cdr.markForCheck(); // Trigger change detection
        this.preferencesForm.markAsPristine(); // Mark form as pristine
      })
      .catch((error: any) => {
        this.isSavingPrefs = false;
        this.snackBar.open(`Error saving preferences: ${error.message || 'Please try again.'}`, 'Close', { duration: 5000 });
        this.cdr.detectChanges();
      });
  }
  
  removeBookmark(bookmark: string): void {
    this.authService.removeBookmark(bookmark).pipe(takeUntil(this.destroy$)).subscribe({
      next: (response) => {
        if (response.success) {
          this.filterBookmarks(response.bookmarks);
          this.snackBar.open('Bookmark removed', 'Close', { duration: 2000 });
          this.cdr.markForCheck();
        } else {
          this.snackBar.open(`Failed to remove bookmark: ${response.message}`, 'Close', { duration: 4000 });
        }
      },
      error: (error) => {
        this.snackBar.open(`Error removing bookmark: ${error.message || 'Please try again.'}`, 'Close', { duration: 5000 });
      }
    });
  }
  
  goToVerse(bookmark: string): void {
    if (bookmark.startsWith('verse:')) {
        const [, surah, verse] = bookmark.split(':');
        this.router.navigate(['/quran'], { 
            queryParams: { 
                surah: surah, 
                verse: verse,
                mode: 'translation'
            } 
        });
    } else if (bookmark.startsWith('mushaf:')) {
        const [, pageStr] = bookmark.split(':');
        this.router.navigate(['/quran'], { 
            queryParams: { 
                mode: 'mushaf', 
                page: pageStr 
            } 
        });
    } else {
        console.warn('Unknown bookmark format:', bookmark);
        this.snackBar.open('Cannot navigate to this bookmark.', 'Close', { duration: 3000 });
    }
  }
  
  goToHistoryEntry(entry: ReadingHistory): void {
    if (entry.type === 'verse' && entry.surah && entry.verse) {
        this.router.navigate(['/quran'], { 
            queryParams: { 
                surah: entry.surah, 
                verse: entry.verse,
                mode: 'translation'
            } 
        });
    } else if (entry.type === 'page' && entry.displayPage) {
        this.router.navigate(['/quran'], { 
            queryParams: { 
                mode: 'mushaf', 
                page: entry.displayPage
            } 
        });
    } else {
        console.warn('Unknown history entry format:', entry);
        this.snackBar.open('Cannot navigate to this history entry.', 'Close', { duration: 3000 });
    }
  }
  
  async clearHistory(): Promise<void> {
    try {
      await this.authService.clearHistory();
      this.snackBar.open('Reading history cleared', 'Close', { duration: 3000 });
    } catch (error: any) {
      this.snackBar.open(`Error clearing history: ${error.message || 'Please try again.'}`, 'Close', { duration: 5000 });
    }
  }
  
  getSurahName(surahNumber: string | number): string {
    const num = typeof surahNumber === 'string' ? parseInt(surahNumber, 10) : surahNumber;
    return this.quranService.getSurahName(num) || `Surah ${num}`;
  }

  async signOut(): Promise<void> {
    try {
      await this.authService.signOut();
    } catch (error) {
      this.snackBar.open(`Sign out failed: ${error}`, 'Close', { duration: 5000 });
    }
  }

  // Format label for slider
  formatLabel(value: number): string {
    return `${value}px`;
  }

  private loadTranslations(): void {
    if (this.translationsLoaded) return;
    
    // Get translations from QuranService
    this.translations = this.quranService.translations.map(t => ({
      id: t.id.toString(),
      name: t.name
    }));
    
    // Load current translation from preferences
    const cachedPrefs = localStorage.getItem('quranReaderPreferences');
    if (cachedPrefs) {
      try {
        const prefs = JSON.parse(cachedPrefs);
        if (prefs.translationId) {
          this.preferencesForm.patchValue({
            selectedTranslation: prefs.translationId
          });
        }
      } catch (error) {
      }
    }
    
    this.translationsLoaded = true;
  }

  // Load user bookmarks
  private loadUserBookmarks(): void {
    this.isLoading = true;
    this.translationBookmarks = [];
    this.mushafBookmarks = [];
    
    this.authService.getBookmarks().pipe(takeUntil(this.destroy$)).subscribe({
      next: (bookmarks) => {
        const bookmarksArray = Array.isArray(bookmarks) ? bookmarks : [];
        
        this.filterBookmarks(bookmarksArray);
        
        this.bookmarksLoaded = true;
        this.isLoading = false;
        this.cdr.markForCheck();
      },
      error: (error) => {
        this.translationBookmarks = [];
        this.mushafBookmarks = [];
        this.bookmarksLoaded = true;
        this.isLoading = false;
        console.error('Error loading bookmarks:', error);
        this.snackBar.open('Failed to load bookmarks.', 'Close', { duration: 3000 });
        this.cdr.markForCheck();
      }
    });
  }

  // Helper to filter bookmarks
  private filterBookmarks(bookmarks: string[]) {
      this.translationBookmarks = bookmarks.filter(b => b?.startsWith('verse:'));
      this.mushafBookmarks = bookmarks.filter(b => b?.startsWith('mushaf:'));
  }

  // Method to get both Arabic and English surah names
  getFullSurahName(surahNumber: string | number): string {
    const surah = this.quranService.surahs.find(s => s.number === Number(surahNumber));
    return surah ? `${surah.englishName} (${surah.name})` : `Surah ${surahNumber}`;
  }

  // Load reciters
  private loadReciters(): void {
    if (this.recitersLoaded) return;
    
    // Get reciters from QuranService
    this.reciters = this.quranService.reciters;
    
    // Load current reciter from preferences
    const cachedPrefs = localStorage.getItem('quranReaderPreferences');
    if (cachedPrefs) {
      try {
        const prefs = JSON.parse(cachedPrefs);
        if (prefs.reciterId) {
          const reciterId = parseInt(prefs.reciterId, 10);
          this.preferencesForm.patchValue({
            selectedReciter: reciterId
          }, { emitEvent: true });
        }
      } catch (error) {
        this.preferencesForm.patchValue({
          selectedReciter: 1
        }, { emitEvent: true });
      }
    }
    
    this.recitersLoaded = true;
  }

  // Add this method to check for duplicates
  private isDuplicateBookmark(bookmark: string): boolean {
    return this.translationBookmarks.includes(bookmark) || this.mushafBookmarks.includes(bookmark);
  }

  private isDuplicateHistory(entry: ReadingHistory): boolean {
    return this.readingHistory.some(h => 
      h.surah === entry.surah && 
      h.verse === entry.verse &&
      new Date(h.timestamp).getTime() > Date.now() - 1000 * 60 // Within last minute
    );
  }

  private isValidVerseForHistory(surah: number, verse: number): boolean {
    return (
      Number.isInteger(surah) &&
      Number.isInteger(verse) &&
      surah > 0 &&
      surah <= 114 &&
      verse > 0
    );
  }

  // Add compareById function for mat-select comparison
  compareById(item1: any, item2: any): boolean {
    return item1 && item2 ? item1 === item2 : item1 === item2;
  }

  private validateReciterId(reciterId: number | undefined): number | null {
    // Check if the reciterId exists in our reciters array
    if (reciterId && this.quranService.reciters.some(r => r.id === reciterId)) {
      return reciterId;
    }
    return null;
  }

  // *** Renamed and wrapped original loadUserData logic ***
  private loadOtherUserData(userId: string): void {
    this.isLoading = true; // Ensure loading is true
    this.cdr.markForCheck();

    forkJoin({
      preferences: this.loadPreferences(userId), // Fetches and initializes form
      bookmarks: this.loadBookmarks(userId)
    })
    .pipe(
      takeUntil(this.destroy$),
      finalize(() => {
        this.isLoading = false; // Stop main loading AFTER forkJoin completes or errors
        this.cdr.markForCheck();
      })
    )
    .subscribe({
      next: (results) => {
        this.filterBookmarks(results.bookmarks || []);
        
        this.subscriptionStatus = this.user?.subscriptionStatus ? {
            plan: this.user.isPremium ? 'premium' : 'free',
            status: this.user.subscriptionStatus,
            currentPeriodEnd: this.user.subscriptionEnd ? new Date(this.user.subscriptionEnd * 1000) : null
        } : null;

        this.loadHistorySeparately();
      },
      error: (err) => {
        console.error('[Profile] Error loading main user data (forkJoin):', err);
        this.error = 'Failed to load profile data. Please try refreshing the page.';
      }
    });
  }

  // Load Preferences
  private loadPreferences(userId: string): Observable<UserPreferences | null> {
    // Check flag
    if (this.preferencesLoaded) return of(this.preferences);

    // Convert Promise to Observable using from()
    return from(this.authService.getUserPreferences()).pipe(
      timeout(10000),
      catchError(error => {
        this.handleDataLoadError(error, 'preferences');
        return of(null); // Return null on error/timeout
      }),
      tap(() => this.preferencesLoaded = true) // Mark as loaded
    );
  }

  // Fix initializeForm method name
  private initializeForm(): void {
    // Pass default values for reciterId, translationId, and fontSize
    this.initializeForms(1, '131', 24);
  }

  async resetPassword(): Promise<void> {
    if (this.profileForm.get('email')?.invalid) {
      this.snackBar.open('Please enter a valid email address', 'Close', {
        duration: 3000
      });
      return;
    }

      const email = this.profileForm.get('email')?.value;
    this.authService.sendPasswordResetEmail(email)
      .then(() => {
        this.snackBar.open('Password reset email sent. Check your inbox.', 'Close', { duration: 5000 });
      })
      .catch(error => {
        this.snackBar.open(`Error sending reset email: ${error.message || 'Please try again.'}`, 'Close', { duration: 5000 });
      });
  }

  // Method to initiate the delete account confirmation dialog
  openDeleteConfirmationDialog(): void {
    const dialogRef = this.dialog.open(ConfirmDialogComponent, {
      width: '400px',
      data: {
        title: 'Delete Account?',
        message: 'Are you sure you want to permanently delete your account and all associated data (including subscription, if active)? This action cannot be undone.',
        confirmButtonText: 'Delete Account',
        confirmButtonColor: 'warn'
      },
      disableClose: true // Prevent closing by clicking outside
    });

    dialogRef.afterClosed().subscribe(async (result) => {
      if (result === true) {
        // User confirmed deletion, proceed
        await this.performAccountDeletion();
      }
    });
  }

  // Updated method to perform the actual deletion via the backend
  private async performAccountDeletion(): Promise<void> {
    if (this.isDeletingAccount) return; // Prevent multiple clicks

    this.isDeletingAccount = true;
    this.cdr.markForCheck(); // Update view to show spinner

    try {
      // Call the new backend endpoint using HttpClient
      const response = await firstValueFrom(this.http.delete<any>(
        `${environment.apiUrl}/api/user/me`
      ));

      // Use optional chaining for safer access
      if (response?.success) {
        console.log('[Profile] Account deletion successful on backend.');
        this.snackBar.open('Your account has been deleted successfully.', 'Close', {
          duration: 5000,
          panelClass: ['snackbar-success'] // Optional: Add success class
        });

        // Perform frontend sign-out and redirect AFTER backend confirms
        await this.authService.signOut(); // Handles cleanup and redirect

      } else {
        // Backend responded but indicated failure
        console.error('[Profile] Backend failed to delete account:', response);
        // Use optional chaining and provide defaults
        const errorMessage = response?.message ?? response?.error ?? 'Failed to delete account on the server.';
        this.snackBar.open(`Error: ${errorMessage}`, 'Close', {
          duration: 7000,
          panelClass: ['snackbar-error'] // Optional: Add error class
        });
      }

    } catch (error: any) {
      console.error('[Profile] Error calling account deletion endpoint:', error);
      let errorMessage = 'An unexpected error occurred.';
      if (error instanceof HttpErrorResponse) {
        // Use optional chaining and provide defaults
        errorMessage = error.error?.message ?? error.error?.error ?? error.message ?? 'Server error during deletion.';
        if (error.status === 401 || error.status === 403) {
          errorMessage = 'Authentication error. Please try logging out and back in.';
        }
      } else if (error instanceof Error) {
        errorMessage = error.message;
      }

      this.snackBar.open(`Account Deletion Failed: ${errorMessage}`, 'Close', {
        duration: 7000,
        panelClass: ['snackbar-error'] // Optional: Add error class
      });

    } finally {
      this.isDeletingAccount = false;
      this.cdr.markForCheck(); // Update view to hide spinner
    }
  }

  async manageSubscription(): Promise<void> {
    this.isCancellingSubscription = true;
    this.cdr.markForCheck();
    try {
      const response = await this.apiService.createCustomerPortalSession();
      if (response?.url) {
        window.location.href = response.url;
      } else {
        throw new Error('No portal URL received from backend.');
      }
    } catch (error: any) {
      this.snackBar.open(`Could not open subscription management: ${error?.error?.error || error?.message || 'Please try again.'}`, 'Close', {
        duration: 7000,
        panelClass: ['snackbar-error']
      });
    } finally {
      this.isCancellingSubscription = false;
      this.cdr.markForCheck();
    }
  }

  // Load Bookmarks
  private loadBookmarks(userId: string): Observable<string[] | null> {
    // This function now primarily returns the raw list for loadOtherUserData
    // The filtering happens via filterBookmarks called from the forkJoin result.
    // Remove the check for bookmarksLoaded as loadOtherUserData handles sequencing.

    return this.authService.getBookmarks().pipe(
      timeout(10000),
      catchError(error => {
        this.handleDataLoadError(error, 'bookmarks');
        return of(null); // Return null on error/timeout
      }),
      tap(() => this.bookmarksLoaded = true) // Mark as loaded
    );
  }

  // Centralized Error Handler for Data Loading
  private handleDataLoadError(error: any, context: string): void {
    console.error(`Error loading data (${context}):`, error);
    let message = `Failed to load ${context}.`;
    if (error instanceof TimeoutError) {
      message = `Loading ${context} timed out. Please try again later.`;
    } else if (error?.status === 403 || error?.status === 401) {
      message = `Authentication error loading ${context}. Please sign in again.`;
      this.authService.signOut(); // Sign out on auth errors
    } else if (error?.message) {
      message = `Error loading ${context}: ${error.message}`;
    }

    // Specific handling for history errors
    if (context === 'history') {
      this.historyLoadingError = message;
      this.historyLoading = false; // Ensure loading stops on error
    } else {
      // General error notification for other contexts
      this.snackBar.open(message, 'Close', { duration: 5000 });
    }
    this.cdr.markForCheck(); // Update UI
  }

  // Make public so template can call it for retry
  public loadHistorySeparately() {
    this.historyLoading = true;
    this.historyLoadingError = null;
    this.cdr.markForCheck(); // Trigger detection for spinner

    this.authService.getReadingHistory().pipe(
      takeUntil(this.destroy$),
      finalize(() => {
        this.filterHistory(this.readingHistory);
        if (this.historyLoading) {
          this.historyLoading = false;
          this.cdr.markForCheck();
        }
      })
    ).subscribe({
      next: (response) => {
        if (response.success) {
          this.readingHistory = response.history;
          this.historyLoaded = true;
          this.historyLoading = false;
          this.cdr.markForCheck();
        } else {
          this.historyLoadingError = 'Failed to load history (API returned success: false)';
          this.readingHistory = [];
          this.historyLoaded = false;
          this.historyLoading = false;
          this.cdr.markForCheck();
        }
      },
      error: (error) => {
        this.historyLoadingError = error.message || 'Failed to load history (network/request error)';
        this.readingHistory = [];
        this.historyLoaded = false;
        this.historyLoading = false;
        this.cdr.markForCheck();
      }
    });
  }

  // Helper to filter history and add type/parsed data
  private filterHistory(history: any[]) {
      this.translationHistory = [];
      this.mushafHistory = [];

      const uniqueEntries = new Map<string, any>();

      history.forEach(entry => {
          if (typeof entry === 'object' && entry !== null) {
              let key: string | null = null;
              let processedEntry: any = { ...entry }; // Clone entry

              if ('surah' in entry && 'verse' in entry) {
                  processedEntry.type = 'verse';
                  key = `verse:${entry.surah}:${entry.verse}`;
              } else if ('page' in entry) {
                  processedEntry.type = 'page';
                  processedEntry.displayPage = this.actualToDisplayPage(entry.page);
                  key = `page:${entry.page}`;
              } else {
                  console.warn("Unknown history entry format:", entry);
                  return; // Skip unknown formats
              }

              if (!uniqueEntries.has(key) || new Date(processedEntry.timestamp) > new Date(uniqueEntries.get(key).timestamp)) {
                  uniqueEntries.set(key, processedEntry);
              }
          }
      });

      const sortedEntries = Array.from(uniqueEntries.values()).sort((a, b) => 
          new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
      );

      sortedEntries.forEach(entry => {
          if (entry.type === 'verse') {
              this.translationHistory.push(entry);
          } else if (entry.type === 'page') {
              this.mushafHistory.push(entry);
          }
      });

      this.translationHistory = this.translationHistory.slice(0, 50);
      this.mushafHistory = this.mushafHistory.slice(0, 50);
  }

  // Helper needed for filtering history (display page calculation)
  private actualToDisplayPage(actualPage: number): number {
    const FIRST_PAGE_OFFSET = 9;
    return Math.max(1, actualPage - FIRST_PAGE_OFFSET); 
  }

  // Add method to handle tab changes
  onTabChanged(event: MatTabChangeEvent): void {
    this.refreshListeningHistory();
    this.cdr.markForCheck();
  }

  refreshListeningHistory(): void {
    this.listeningSequences = this.listening.list();
    this.listeningTotalMs = this.listeningSequences.reduce((sum, seq) => sum + this.listening.totalListenedMs(seq), 0);
    this.listeningPlayCount = this.listeningSequences.reduce((sum, seq) => sum + seq.plays.length, 0);
  }

  toggleListeningDetails(id: string): void {
    this.expandedListeningId = this.expandedListeningId === id ? null : id;
  }

  playListeningAgain(sequence: ListeningSequence): void {
    this.router.navigate(['/quran'], {
      queryParams: {
        mode: 'translation',
        surah: sequence.surah,
        verse: sequence.startVerse || 1,
        reciter: sequence.reciterId,
        listen: sequence.id,
      },
    });
  }

  removeListening(sequence: ListeningSequence): void {
    this.listening.remove(sequence.id);
    this.refreshListeningHistory();
    this.cdr.markForCheck();
  }

  clearListeningHistory(): void {
    const dialogRef = this.dialog.open(ConfirmDialogComponent, {
      width: '400px',
      data: {
        title: 'Clear listening history?',
        message: 'This removes every saved recitation, play count and listening time from this device.',
        confirmButtonText: 'Clear',
        confirmButtonColor: 'warn'
      }
    });
    dialogRef.afterClosed().subscribe(result => {
      if (result !== true) return;
      this.listening.clear();
      this.refreshListeningHistory();
      this.cdr.markForCheck();
    });
  }
} 