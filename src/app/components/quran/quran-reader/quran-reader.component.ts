export {};

import { Component, OnInit, OnDestroy, Input, Output, EventEmitter, ViewChild, ElementRef, ChangeDetectorRef, Injector, NgZone, HostListener, HostBinding, ViewEncapsulation, Renderer2, ViewContainerRef, inject, CUSTOM_ELEMENTS_SCHEMA } from '@angular/core';
import { CommonModule } from '@angular/common';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { DomSanitizer, SafeHtml, Title, Meta, SafeResourceUrl } from '@angular/platform-browser';
import { Observable, Subscription, Subject, of, forkJoin, from, throwError, timer, combineLatest, EMPTY, firstValueFrom, BehaviorSubject } from 'rxjs';
import { catchError, map, switchMap, debounceTime, distinctUntilChanged, finalize, take, filter, tap, retry, takeUntil, mergeMap, shareReplay, timeout } from 'rxjs/operators';
import { trigger, state, style, transition, animate } from '@angular/animations';

// Angular Material Modules (Cleaned up duplicates)
import { MatSliderModule } from '@angular/material/slider';
import { MatIconModule } from '@angular/material/icon';
import { MatButtonModule } from '@angular/material/button';
import { MatSelectModule } from '@angular/material/select';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { MatListModule } from '@angular/material/list';
import { MatMenuModule } from '@angular/material/menu';
import { MatTooltipModule } from '@angular/material/tooltip';
import { MatDialogModule, MatDialog } from '@angular/material/dialog';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSnackBar } from '@angular/material/snack-bar';
import { DragDropModule } from '@angular/cdk/drag-drop'; // <-- Import this
import { MatButtonToggleModule } from '@angular/material/button-toggle'; // <-- ADD THIS LINE
import { MatBottomSheetModule, MatBottomSheet } from '@angular/material/bottom-sheet';

import { QuranService, QuranVerse, Reciter, Surah, Juz, WordDetails } from '../../../services/quran.service';
import { QuranFontLoaderService } from '../../../services/quran-font-loader.service';
import { TafsirDatabaseService } from '../../../services/tafsir-database.service';
import { SttService } from '../../../services/stt.service';
import { QuranFlashService } from '../../../services/quran-flash.service';
import { ToastService } from '../../../services/toast.service';
import { environment } from '../../../../environments/environment';
import { ClickOutsideDirective } from '../../../directives/click-outside.directive';
import { AppUser, FirebaseAuthService, UserPreferences, BookmarkResponse, ReadingHistoryResponse } from '../../../services/firebase-auth.service';
import { ReadingHistory } from '../../../interfaces/reading-history.interface'; // Add import
import { PremiumPromptDialogComponent } from '../../dialogs/premium-prompt-dialog/premium-prompt-dialog.component';
import { PreferencesService } from '../../../services/preferences.service';
import { ThemeService } from '../../../services/theme.service';
import { AnalyticsService } from '../../../services/analytics.service';
// +++ ADD Import for the new dialog +++
import { PremiumFeaturesDialogComponent } from '../../dialogs/premium-features-dialog/premium-features-dialog.component';
// Correct import for SafeHtmlPipe
import { SafeHtmlPipe } from '../../../pipes/safe-html.pipe';
import { ProgressService } from 'src/app/services/progress.service';
import { SubmissionService } from 'src/app/services/submission.service';
import { AudioRecordingService } from 'src/app/services/audio-recording.service';
import { AudioUploadService } from 'src/app/services/audio-upload.service';
import {
  ActiveListeningPlay,
  ListeningHistoryService,
  ListeningKind,
  ListeningMode,
  ListeningResumePoint,
  ListeningSequence,
  ListeningSequenceInput,
  formatDuration,
} from 'src/app/services/listening-history.service';
import { ChapterAudio } from 'src/app/services/quran.service';
import { Firestore } from '@angular/fire/firestore';

interface SearchSuggestion {
  type: 'surah' | 'verse';
  name?: string;
  translation: string;
  number?: number;
  surahNumber?: string;
  verseNumber?: string;
  text?: string;
  highlightedText?: string;
}

interface MushafPage {
  page: number;
  imageUrl: string;
  ayahs?: any[];
}

interface MushafContent {
  showBismillah: boolean;
  lines: Array<{
    text: string;
    verseNumber?: number;
  }>;
  currentSurah?: number;
}

interface SurahResponse {
  verse?: {
    page: number;
  };
}

interface TimingData {
  surah: number;
  ayah: number;
  segments: [number, number, number, number][];
  stats: { insertions: number; deletions: number; transpositions: number; };
}

interface HomeworkBar {
  visible: boolean;
  title?: string;
  notes?: string;
  dueAt?: Date;
  minimized?: boolean; // Add minimized state for compact view during playback
}

@Component({
  selector: 'app-quran-reader',
  standalone: true,
  // Removed ChangeDetectionStrategy.OnPush
  imports: [
    CommonModule,
    RouterModule,
    FormsModule,
    // Material Modules
    MatSliderModule,
    MatIconModule,
    MatButtonModule,
    MatSelectModule,
    MatFormFieldModule,
    MatInputModule,
    MatProgressSpinnerModule,
    MatSlideToggleModule,
    MatListModule,
    MatMenuModule,
    MatDialogModule,
    MatTooltipModule,
    MatBottomSheetModule,
    // CDK Modules
    DragDropModule,
    MatButtonToggleModule, // <-- ADD THIS LINE
    ClickOutsideDirective, // Ensure ClickOutsideDirective is imported
    // +++ ADD SafeHtmlPipe to imports +++
    SafeHtmlPipe,
  ],
  schemas: [CUSTOM_ELEMENTS_SCHEMA], // Allow custom HTML elements like <rule>
  templateUrl: './quran-reader.component.html',
  styleUrls: ['./quran-reader.component.scss'],
  animations: [
    trigger('slideInOut', [
      state('in', style({ transform: 'translateY(0)' })),
      state('out', style({ transform: 'translateY(-100%)' })),
      transition('in => out', animate('300ms ease-in-out'))
    ])
  ]
})
export class QuranReaderComponent implements OnInit, OnDestroy {
  @Input() selectedSurah: number = 1;
  @Output() surahSelectionChange = new EventEmitter<number>();
  @ViewChild('verseContainer') verseContainer!: ElementRef;
  @ViewChild('audioPlayerRef') audioPlayerRef!: ElementRef<HTMLAudioElement>;
  surahs: Surah[] = [];
  currentSurah: number = 1;
  currentVerse: number = 1;
  verses: QuranVerse[] = [];
  selectedVerse?: QuranVerse;
  tafsir: string = '';
  bookmarks: string[] = [];
  
  // Anonymous user support
  isAuthenticated: boolean = false;
  showBookmarkPrompt: boolean = false;
  
  selectedReciter: Reciter = {
    id: 1,  // Default to Mishari Rashid al-`Afasy
    name: 'Mishari Rashid al-`Afasy',
    identifier: 'ar.alafasy',
    style: 'Murattal',
    surahIdentifier: 'ar.alafasy'
  };
  reciters: Reciter[] = [];
  audioPlayer: HTMLAudioElement = new Audio();
  isPlaying: boolean = false;
  audioPaused: boolean = true;
  playerMuted = false;
  currentTime: string = '0:00';
  duration: string = '0:00';
  progress: number = 0;
  currentlyPlaying: string = '';
  currentPlayingVerse: number | null = null;
  selectedTafsir: string = 'en.tafsir-ibn-kathir';
  selectedTranslation: string = '20'; // Default to Sahih International (ID 20)
  translations: any[] = [];
  isPlayingFullSurah: boolean = false;
  currentVerseIndex: number = 0;
  selectedWord: { text: string, translation: string } | null = null;
  searchQuery: string = '';
  searchResults: any[] = [];
  searchSuggestions: SearchSuggestion[] = [];
  isSearching: boolean = false;
  showSuggestions: boolean = false;
  selectedWordDetails: WordDetails | null = null;
  juzList: Juz[] = [];
  selectedJuz?: number;
  currentWord?: { text: string; audioUrl: string };
  isPlayingWord: boolean = false;
  fontSize: number = 24;
  isDarkMode: boolean = false;
  showWordByWord: boolean = false;
  arabicFont: 'uthmani' | 'naskh' = 'uthmani';
  showingTranslation: boolean = true;
  showTajweedLegend: boolean = false;
  showTajweedLegendDialog: boolean = false;
  tajweedEnabled: boolean = typeof document !== 'undefined'
    && document.documentElement.classList.contains('dark')
      ? false
      : true;
  currentSurahDetails?: Surah;
  isRepeatEnabled: boolean = false;
  currentRecitingVerse: number | null = null;
  currentWordIndex: number | null = null;
  // Add missing word audio properties
  wordProgress: number = 0;
  wordCurrentTime: string = '0:00';
  wordDuration: string = '0:00';
  private verseTimestamps: { [key: string]: number } = {};
  private verseCheckInterval: any;
  private verseTimings: Array<{
    verse_number: number;
    timestamp_from: number;
    timestamp_to: number;
  }> = [];
  private scrollBuffer: number = 300; // 300ms buffer between scrolls
  private verseBuffer: number = 0.1; // 100ms buffer for verse timing
  isMushafView: boolean = false;
  arabicFontSize: number = 32;
  mushafPages: MushafPage[] = [];
  currentPage: number = 10;       // For actual file access (10-627)
  readonly FIRST_PAGE = 10;       // First actual page number
  readonly LAST_PAGE = 613;       // Last actual page number (604 + 9)
  readonly DISPLAY_TOTAL = 604;   // Total displayable pages
  totalPages: number = 604;       // For backward compatibility
  mushafContent: MushafContent | null = null;
  previousMushafContent: MushafContent | null = null;
  mushafPage: MushafPage | null = null;
  mushafZoom: number = 0.8; // Default zoom 80%
  mushafMode: 'single' | 'double' = 'single';
  surahName: string = '';
  pageImageUrl: string = '';
  pageSubscription?: Subscription;
  ayahs: any[] = [];
  isDoublePageView = false;
  secondPageImageUrl: string = '';
  pageInput: number = 1;
  surahNumber: number = 1;
  isPremiumUser = false; // Add property to track premium status
  @ViewChild('searchContainer') searchContainer!: ElementRef;
  verse: QuranVerse | null = null;
  activeWord: any = null;
  isMobile = window.innerWidth < 768;
  @ViewChild('wordPopoverRef') wordPopoverRef?: ElementRef<HTMLElement>;
  // Tablets are wider than the isMobile breakpoint but still have no hover, so key the
  // tap-to-translate popover to hover support rather than screen width.
  private readonly isHoverlessDevice = window.matchMedia?.('(hover: none)').matches ?? false;
  wordPopover: {
    translation: string;
    left: number;
    top: number;
    arrowLeft: number | null;
    below: boolean;
  } | null = null;
  private tappedWordElement: HTMLElement | null = null;
  private tappedWordRect: DOMRect | null = null;
  preferences: any = {
    lastState: { lastSurah: 1, lastVerse: 1 },
    selectedTranslation: '20', // Default to Sahih International (ID 20)
    selectedTafsir: 'en.tafsir-ibn-kathir',
    fontSize: 24,
    bookmarks: []
  };
  // Add these properties
  private audioElement: HTMLAudioElement | null = null;
  private currentlyPlayingVerse: number | null = null;
  currentPreferences: any = { reciterId: 1 };
  navigationTimeout: any;
  // Add these properties at the top of the class
  private audioLoadingTimeout: any;
  isAudioLoading = false; // Use this consistently for audio loading state
  private currentAudioUrl: string | null = null;
  // Add these properties to the class
  private timingData: Map<string, TimingData[]> = new Map();
  private currentAyahTimings: TimingData | null = null;
  private verseTimeRanges: Map<string, Map<number, { start: number, end: number }>> = new Map();
  // Add these properties to the class
  private audioContext: AudioContext | null = null;
  private audioSource: MediaElementAudioSourceNode | null = null;
  private analyser: AnalyserNode | null = null;
  private audioBuffer: AudioBuffer | null = null;
  private audioDataArray: Uint8Array | null = null;
  private rafId: number | null = null;
  private lastRenderedVerseTime: number = 0;
  private scrollAnimating: boolean = false;
  private verseHighlightElements: Map<number, HTMLElement> = new Map();
  private audioStartTime: number = 0;
  private audioPositionMarker: HTMLElement | null = null;
  // Flag to track if we initialized Web Audio
  private webAudioInitialized: boolean = false;
  
  // Add these constants for better control
  private readonly SCROLL_ANIMATION_DURATION = 800; // ms
  private readonly VERSE_PRELOAD_TIME = 1000; // ms
  private readonly POSITION_UPDATE_INTERVAL = 16; // ~60fps
  
  // Add a debounced version of updateUrlParams
  private urlUpdateTimeoutId: any = null;
  private lastUrlUpdateTime: number = 0;
  private readonly URL_UPDATE_DEBOUNCE_TIME = 300; // ms

  readingHistory: ReadingHistory[] = [];  // Update type from any[]

  // Add verse caching
  private versesCache: Map<string, {verses: any[], timestamp: number}> = new Map();
  private readonly CACHE_DURATION = 5 * 60 * 1000; // 5 minutes

  // Consolidate preference saving logic
  private debounceTimer: any;
  private readonly DEBOUNCE_TIME = 2000; // 2 seconds

  // Add debounced history saving
  private historyDebounceTimer: any;
  private readonly HISTORY_DEBOUNCE_TIME = 2000; // Increased debounce time

  private loadSurahSubscription: Subscription | null = null; // Add this property
  private isScrolling = false;
  private scrollDebounceTimer: any = null; // Timer for scroll event debouncing
  private readonly SCROLL_DEBOUNCE_TIME = 200; // Increased debounce time slightly

  // Define the state key
  private readonly quranReaderStateKey = 'quranReaderState';

  // Add state for minimized controls
  public isControlsMinimized = false; // Start expanded by default

  // +++ ADD state for main controls minimized +++
  public isMainControlsMinimized = false; // Start expanded

  // +++ ADD property to track last scroll position +++
  private lastScrollTop: number = 0;
  private readonly scrollThreshold = 10; // Pixels to scroll before reacting

  // State for main controls
  public isPopupOpen = false; // Popup is initially closed

  // ++ NEW State for Audio Player ++ 
  public isAudioPlayerMinimized = false; 
  public isDraggingBubble: boolean = false; // <<< ADD THIS LINE

  // ++ NEW State for Mobile Mushaf Bottom Bar ++
  public isMobileMushafBarVisible = true; // Added this line
  private mobileBarHideTimeout: any = null;

  private routeParamsSub: Subscription | null = null; // Subscription for query params
  // initialModeDetermined: boolean = false; // <<< REMOVE this flag

  // ++ Add properties to store state before switching to Mushaf ++ 
  private lastTranslationSurah: number = 1;
  private lastTranslationVerse: number = 1;
  private lastMushafPage: number = 1; // Actual page number (10-613)
  private isTogglingView: boolean = false; // Flag to prevent concurrent toggles
  private ignoreNextQueryParamChange: boolean = false; // Flag to ignore URL update from toggleView
  private initialLoadComplete: boolean = false; // Flag for initial load

  isLoading: boolean = false; // Add isLoading flag back

  isTafsirModalOpen: boolean = false; // <<< Add this property declaration

  isMobileHeaderHidden = false; // State for mobile header visibility
  private lastScrollPosition = 0;

  public isSidebarVisible = false;
  private resizeObserver!: ResizeObserver;
  public homeworkBar: HomeworkBar = { visible: false };
  private assignmentId: string | null = null;
  public assignmentStartAyah: number | null = null;
  public assignmentEndAyah: number | null = null;
  public isPlayingAssignmentAudio: boolean = false;
  public assignmentAudioPlaylist: number[] = [];
  
  // Reader playback state (separate from assignment mode)
  public isPlayingReaderAudio: boolean = false;
  public readerAudioPlaylist: number[] = [];
  public currentReaderVerseIndex: number = 0;
  public showPlaybackOptions: boolean = false;
  public customRangeStart: number = 1;
  public customRangeEnd: number = 1;
  public lastClickedVerse: number | null = null;
  public isReaderLoopEnabled: boolean = false;

  /** Hours to keep reciting. Null plays until the listener stops it. */
  public listenHours: number | null = null;
  public listenHoursDraft = 1;
  /** Total passes to play. Null when the mode is not "count". */
  public repeatTarget: number | null = null;
  public repeatPassesDone = 0;
  public listenMode: ListeningMode = 'once';
  public repeatCountDraft = 7;
  public playScope: 'surah' | 'range' | 'verse' = 'surah';
  public followAlong = false;
  public singleVerse = 1;
  public expandedSequenceId: string | null = null;
  public pendingResume: ListeningResumePoint | null = null;
  public readonly countPresets = [3, 7, 11, 21, 41, 100];
  public readonly hourPresets = [0.5, 1, 2, 4, 8];
  public readonly formatDuration = formatDuration;
  public listenRemainingLabel = '';
  public finishingCurrentUnit = false;
  public audioRecovering = false;
  public resumeBlocked = false;
  public playerSheet: 'none' | 'timer' | 'history' = 'none';
  public showHistoryInDialog = false;
  public listeningHistory: ListeningSequence[] = [];
  public listeningHistoryService = inject(ListeningHistoryService);
  private activePlay: ActiveListeningPlay | null = null;
  /** The sequence the active play belongs to, as it was when it started (hours left and the resumed ayah do not change it). */
  private activeSequence: ListeningSequenceInput | null = null;
  /** Set by "Continue" until audio starts, so the earlier play is reopened instead of a new one being logged. */
  private pendingContinue: ListeningResumePoint | null = null;
  /** Offset to jump to once the next audio file knows its length. */
  private pendingSeekSec: number | null = null;
  private playLeftOnHide: { play: ActiveListeningPlay; sequence: ListeningSequenceInput | null } | null = null;
  /** Spot captured before closing the player resets the session clock, so hours left survive. */
  private stopPoint: ListeningResumePoint | null = null;
  private listenMeter: ReturnType<typeof setInterval> | null = null;
  private listenMeterLast = 0;
  private listenMeterPendingMs = 0;
  private activeSessionKind: ListeningKind | null = null;
  private activeSessionStart: number | null = null;
  private activeSessionEnd: number | null = null;
  private sessionStartedAt: number | null = null;
  private sessionLimitMs: number | null = null;
  private timerFrozenAt: number | null = null;
  private sessionClock: ReturnType<typeof setInterval> | null = null;
  private sessionPendingRemember = false;
  private preserveListeningClock = false;
  private preserveRepeatProgress = false;
  private stopAtEndOfSurahPass = false;
  private sessionFinishesSurah = false;
  private timedCompletionAnnounced = false;
  private wantsPlayback = false;
  private intentionalPause = false;
  private suppressResume = false;
  private resumeTimer: ReturnType<typeof setTimeout> | null = null;
  private resumeAttempt = 0;
  private readerGeneration = 0;
  private keepAliveCtx: AudioContext | null = null;
  private keepAliveNodes: { stop: () => void } | null = null;
  private playbackGuardsInstalled = false;
  private readonly onForegroundAudio = (event?: Event): void => {
    if (event?.type === 'pageshow' && (event as PageTransitionEvent).persisted) this.reopenPlayAfterPageCache();
    this.saveListenedTime();
    this.tickSessionClock();
    this.recoverFromInterruption();
  };
  private readonly onPageHide = (): void => {
    this.saveListenedTime();
    this.saveResumePoint();
    this.playLeftOnHide = this.activePlay ? { play: this.activePlay, sequence: this.activeSequence } : null;
    if (this.activePlay) this.endActivePlay('left');
    this.listeningHistoryService.flush();
  };
  
  // Jump to verse feature
  public showJumpToVerseDialog: boolean = false;
  public jumpToVerseNumber: number = 1;
  
  // Audio recording state
  public isRecording: boolean = false;
  public recordingDuration: number = 0;
  public recordedAudioBlob: Blob | null = null;
  public recordedAudioUrl: string | null = null;
  private recordingTimer: any = null;
  private recordingAudioElement: HTMLAudioElement | null = null;
  
  // Properties that were removed and are causing errors
  public isSettingsOpen: boolean = false;
  public isTafsirOpen: boolean = false;
  user: AppUser | null = null;
  private destroy$ = new Subject<void>();
  debouncedScrollHandler!: () => void;
  @ViewChild('mainControlsElement') mainControlsElement!: ElementRef;

  private firestore = inject(Firestore);

  constructor(
    public quranService: QuranService,
    private fontLoader: QuranFontLoaderService,
    private sttService: SttService,
    private quranFlash: QuranFlashService,
    private router: Router,
    private sanitizer: DomSanitizer,
    private authService: FirebaseAuthService, // Ensure injected
    private toastService: ToastService,
    public route: ActivatedRoute,
    private changeDetector: ChangeDetectorRef, // Use changeDetector consistently
    private http: HttpClient,
    private ngZone: NgZone,
    private titleService: Title, // Inject Title
    private metaService: Meta,    // Inject Meta
    private dialog: MatDialog,
    private snackBar: MatSnackBar,
    private preferencesService: PreferencesService,
    private cdr: ChangeDetectorRef,
    private tafsirDatabaseService: TafsirDatabaseService,
    private zone: NgZone,
    private renderer: Renderer2,
    private bottomSheet: MatBottomSheet,
    private _elementRef: ElementRef,
    private progressService: ProgressService,
    private submissionService: SubmissionService,
    private audioRecordingService: AudioRecordingService,
    private audioUploadService: AudioUploadService,
    private themeService: ThemeService,
    private analytics: AnalyticsService
  ) {
    // Initialize the debounced scroll handler here
    this.debouncedScrollHandler = this.debounce(() => {
       this.detectAndUpdateCurrentVerse();
    }, this.SCROLL_DEBOUNCE_TIME);

    // Initialize displayPageNumber$ observable (adjust logic as needed)
    this.displayPageNumber$ = this.route.queryParams.pipe(
       map(params => this.actualToDisplayPage(params['page'] ? parseInt(params['page'], 10) : 1)),
       takeUntil(this.destroy$)
     );
    // Don't set reciters here, wait for ngOnInit
    this.reciters = []; // Initialize as empty array
  }

  // Define the key for saving navigation state
  private readonly lastNavStateKey = 'quranReaderLastNavState';

  // ++ STEP 1: Add BehaviorSubject for bookmarks ++
  private bookmarksSubject = new BehaviorSubject<string[]>([]);
  bookmarks$ = this.bookmarksSubject.asObservable();

  // ++ STEP 2: Add BehaviorSubject for displayPageNumber ++
  private displayPageNumberSubject = new BehaviorSubject<number>(1);
  displayPageNumber$ = this.displayPageNumberSubject.asObservable();

  // ++ STEP 3: Create combined Observable for bookmark status ++
  isCurrentPageBookmarked$: Observable<boolean> = combineLatest([
    this.bookmarksSubject,     // Use the subject here
    this.displayPageNumberSubject // Use the subject here
  ]).pipe(
    map(([bookmarks, displayPage]) => {
      const bookmarkString = `mushaf:${displayPage}`;
      return bookmarks.includes(bookmarkString);
    }),
    distinctUntilChanged(), // Only emit when the boolean value actually changes
    shareReplay(1) // Share the last emitted value with new subscribers
  );

  async ngOnInit() {
    this.installPlaybackGuards();
    this.listeningHistory = this.listeningHistoryService.list();
    // Check authentication status for anonymous user support
    this.authService.isLoggedIn$.pipe(
      takeUntil(this.destroy$)
    ).subscribe(isLoggedIn => {
      this.isAuthenticated = isLoggedIn;
      this.cdr.markForCheck();
    });
    
    // --- Assignment Mode Check (Highest Priority) ---
    const queryParams = this.route.snapshot.queryParams;
    if (queryParams['mode'] === 'assignment') {
      await this.handleAssignmentMode(queryParams);
      // Restore any saved recording for this assignment
      await this.restoreRecording();
      // We might want to skip the rest of the default init
      // or carefully merge the states. For now, let's assume it takes over.
      return; 
    }

    this.debouncedScrollHandler = this.debounce(() => {
      this.detectAndUpdateCurrentVerse();
    }, this.SCROLL_DEBOUNCE_TIME);
    window.addEventListener('scroll', this.debouncedScrollHandler);

    this.isLoading = true;
    this.changeDetector.markForCheck();

    try {
        // 1. Load essential non-user data first (can run in parallel)
        // AND load user preferences concurrently, but DON'T await them here
        const nonUserDataPromise = Promise.all([
            this.loadSurahs(),
            this.loadTranslationsData(),
            this.loadRecitersData(),
        ]);
        
        // Trigger preferences load but don't block
        const preferencesPromise = this.loadUserPreferences(true); 
        // We'll get the result later or use defaults/URL params first

        await nonUserDataPromise; // Wait for non-user data
        this.checkDarkMode();
        
        // Wait for preferences ONLY to get lastState if needed for default view
        const prefs = await preferencesPromise;
        this.applyTajweedPreference(prefs || this.preferences);
        this.changeDetector.markForCheck(); 

        // Ensure selectedTranslation is a valid ID from the loaded translations
        if (this.translations.length > 0) {
          const preferredTranslationId = this.preferences.selectedTranslation || '20'; // Default to 20 if pref is null/undefined
          const translationExists = this.translations.some(t => String(t.id) === preferredTranslationId);
          
          if (translationExists) {
            this.selectedTranslation = preferredTranslationId;

          } else {

            this.selectedTranslation = '20'; // Default to Sahih International
            // Also update preferences object so the default is saved
            this.preferences.selectedTranslation = '20';
             // Save updated preference immediately if it was invalid
             this.savePreferences();
          }
        } else {
           // If translations failed to load, ensure a default is set
            this.selectedTranslation = '20';
             this.preferences.selectedTranslation = '20';
        }

        // 3. Determine Initial State (URL > Defaults) - Simplified
        let initialSurah: number = 1;
        let initialVerse: number = 1;
        let initialPage: number = 1; // Display page (1-604)
        let initialModeIsMushaf: boolean = false;
        let stateSource: string = 'defaults (forced translation)';

        const queryParams = this.route.snapshot.queryParams;

        const routePage = queryParams['page'] ? parseInt(queryParams['page'], 10) : null;
        const routeMode = queryParams['mode'];
        const routeSurah = queryParams['surah'] ? parseInt(queryParams['surah'], 10) : null;
        const routeVerse = queryParams['verse'] ? parseInt(queryParams['verse'], 10) : null;

        // --- Simplified Prioritization Logic ---

        // 1. URL Parameter Check (Highest Priority)
        // Check if URL specifies Mushaf mode and a page
        if (routeMode === 'mushaf' && routePage) {
            // URL requests Mushaf view
            stateSource = 'url (mushaf)';
            initialModeIsMushaf = true; // Set to Mushaf based on URL
            initialPage = (routePage >= 1 && routePage <= this.DISPLAY_TOTAL) ? routePage : 1;
            const actualPage = this.displayToActualPage(initialPage);
            initialSurah = this.getSurahFromPage(actualPage) || 1;
            initialVerse = 1; // Verse irrelevant for Mushaf page mode
            this.currentPage = actualPage;
        } 
        // Check if URL specifies a Surah or Verse (implies Translation mode)
        else if (routeSurah || routeVerse) {
            // URL requests Translation view (implicitly or explicitly)
            stateSource = 'url (translation)';
            initialModeIsMushaf = false; // Set to Translation based on URL
            initialSurah = (routeSurah && routeSurah >= 1 && routeSurah <= 114) ? routeSurah : 1;
            const surahInfo = this.surahs.find(s => s.number === initialSurah);
            const maxVerse = surahInfo ? surahInfo.numberOfAyahs : 1;
            initialVerse = (routeVerse && routeVerse >= 1 && routeVerse <= maxVerse) ? routeVerse : 1;
            // Determine page based on Surah start for Translation view
            initialPage = this.actualToDisplayPage(this.quranFlash.surahPageMap[initialSurah] || this.FIRST_PAGE);
            this.currentPage = this.displayToActualPage(initialPage);
        } 
        // 2. Defaults (No relevant URL params) -> Force Translation
        else {
            stateSource = 'defaults (forced translation)';
            initialModeIsMushaf = false; // Always default to translation now
            // Load last *translation* state if available from prefs, otherwise pure defaults
            initialSurah = prefs?.lastState?.lastTranslationSurah || 1;
            const surahInfo = this.surahs.find(s => s.number === initialSurah);
            const maxVerse = surahInfo ? surahInfo.numberOfAyahs : 1;
            initialVerse = (prefs?.lastState?.lastTranslationVerse && prefs.lastState.lastTranslationVerse >= 1 && prefs.lastState.lastTranslationVerse <= maxVerse) ? prefs.lastState.lastTranslationVerse : 1;
            initialPage = this.actualToDisplayPage(this.quranFlash.surahPageMap[initialSurah] || this.FIRST_PAGE);
            this.currentPage = this.displayToActualPage(initialPage);
        }

        // --- Apply Determined Initial State ---
        this.isMushafView = initialModeIsMushaf;
        this.currentSurah = initialSurah;
        this.selectedSurah = initialSurah;
        this.currentVerse = initialVerse;
        this.displayPageNumberSubject.next(initialPage);
        this.pageInput = initialPage;
        this.updateTitleAndMeta(initialSurah);
        
        // Ensure controls state is properly initialized
        // If no saved preference, start with controls expanded (not minimized)
        if (!prefs?.lastState?.isMainControlsMinimized) {
          this.isMainControlsMinimized = false;
          this.isPopupOpen = false;
        }

        // --- Load Initial Content IMMEDIATELY---
        this.loadInitialContent(this.currentSurah, this.currentVerse, this.isMushafView, initialPage);

        // --- Post-Content Load Setup ---
        this.initialLoadComplete = true;

        if (queryParams['listen']) {
          this.openPlaybackFromHistory(String(queryParams['listen']));
        }

        const resume = this.listeningHistoryService.getResumePoint();
        if (resume && !queryParams['listen'] && Date.now() - resume.savedAt < 24 * 60 * 60 * 1000) {
          this.pendingResume = resume;
        }

        this.subscribeToRouteParams();
        // Load secondary data (bookmarks/history) in the background
        this.loadSecondaryData().catch(err => console.warn("Error loading secondary data:", err)); // Keep this one warn

        this.route.queryParamMap.subscribe(async (params) => {
          if (params.get('mode') === 'assignment') {
            const surah = Number(params.get('surah') ?? 1);
            const startAyah = Number(params.get('start') ?? 1);
            const endAyah = Number(params.get('end') ?? startAyah);
            this.assignmentId = params.get('aid');

            // This is a simplified flow for assignment mode.
            // You might need to integrate this more deeply with your existing `ngOnInit` logic.
            await this.loadSurah(surah).toPromise();
            // These methods need to be implemented or adapted:
            // this.highlightRange(startAyah, endAyah); 
            // this.queueVerseAudioRange(surah, startAyah, endAyah);
            this.scrollToVerse(startAyah);
            this.homeworkBar = { visible: true, title: 'Homework Assignment' }; // Fetch title from service
            return; // Exit to not run the default init logic
          }

          // Default initialization logic
          // ... (The rest of your existing ngOnInit)
        });

    } catch (error) {

        this.isLoading = false;
        this.changeDetector.markForCheck();
        // Handle critical error (e.g., show error message to user)
    }
    // Note: isLoading is now managed primarily within loadInitialContent and loadMushafPage
  }

  // Helper to update title and meta tags
  private updateTitleAndMeta(surahNumber: number): void {
    const surahDetails = this.surahs.find(s => s.number === surahNumber);
    const surahName = surahDetails ? `${surahDetails.englishName} (${surahDetails.name})` : `Surah ${surahNumber}`;
    const title = `${surahName} - Quran Reader | Nura AI`;
    const description = `Read and listen to Surah ${surahName} from the Holy Quran online with Nura AI. Includes translation, tafsir, audio, and Mushaf view.`;

    this.titleService.setTitle(title);
    this.metaService.updateTag({ name: 'description', content: description });
    // Add other relevant meta tags if needed (e.g., Open Graph)
  }

  public loadSurah(surahNumber: number): Observable<void | null> {
    this.isAudioLoading = true;
    // *** Set currentSurah immediately when starting load ***
    this.currentSurah = surahNumber;
    this.selectedSurah = surahNumber; // Also sync dropdown immediately
    // REMOVE this line: this.currentVerse = 1; // Reset verse

    // Return the observable stream
    return this.quranService.getSurah(surahNumber, this.selectedTranslation, this.selectedReciter.id).pipe(
      map(verses => {
        this.verses = verses;
        
        // Preload QCF V4 fonts after verses are loaded so tajweed colors can render
        if (this.tajweedEnabled) {
          setTimeout(() => this.preloadTajweedFonts(), 100);
        }
        
        this.currentSurahDetails = this.surahs.find(s => s.number === surahNumber);

        this.setCachedVerses(surahNumber, this.selectedReciter.id, verses);
        this.isAudioLoading = false;
      }),
      catchError(error => {

        this.isAudioLoading = false;
        this.toastService.showError('Failed to load surah data.');
        return of(null);
      })
    );
  }

  // *** UPDATED HELPER METHOD ***
  // Helper to load initial content based on determined state
  private loadInitialContent(surah: number, verse: number, isMushaf: boolean, targetDisplayPage?: number): void { 

    if (isMushaf) {
      // Use the explicitly passed targetDisplayPage if available, otherwise fallback to currentPage
      const pageToLoad = targetDisplayPage ? this.displayToActualPage(targetDisplayPage) : this.currentPage;

      this.loadMushafPage(pageToLoad);
    } else {
       // Translation Mode
       this.isMushafView = false; // Ensure view state is correct
       // Set Surah immediately, but NOT verse yet
       this.currentSurah = surah;
       this.selectedSurah = surah; // Sync dropdown

       this.analytics.trackQuranRead(surah, verse, 'translation');

       this.loadSurahSubscription?.unsubscribe();
       this.loadSurahSubscription = this.loadSurah(surah).pipe(
          finalize(() => {
              this.isLoading = false;
              // *** Set the target verse *after* surah load completes ***
              this.currentVerse = verse;

              // Scroll to verse AFTER loading finishes and verse is set
              setTimeout(() => {
                  this.scrollToVerse(verse); // Now scroll to the correct verse
              }, 200); // Keep delay for rendering
              this.updateUrlParams(); // URL will now have correct surah and verse
          })
       ).subscribe({
            error: (err) => {
              this.isLoading = false; // Ensure loading is stopped on error
            }
       });
    }
  }

  // *** SIMPLIFIED HELPER METHOD ***
  // Helper to load non-essential data (preferences, history, bookmarks)
  private async loadSecondaryData(): Promise<void> {
    //this.showLoadingUI(); // <-- Remove argument

    // Load preferences, history (async), and bookmarks (observable)
    // Convert bookmark observable to promise for Promise.all
    const bookmarksPromise = firstValueFrom(this.loadBookmarks());

    await Promise.all([ 
      this.loadUserPreferences(), 
      bookmarksPromise, // Wait for the bookmark loading to complete
      this.loadReadingHistory()
    ]);

    // --- Restore state from LocalStorage AFTER loading prefs/bookmarks/history --- 
 
    // --- End of localStorage restoration ---

    // Setup view mode based on the potentially restored state
    this.setupViewMode();

    //this.hideLoadingUI(); // <-- Remove argument
  }

  private scrollToVerse(verseNumber: number, maxAttempts: number = 5): boolean {
    if (!verseNumber || this.isMushafView) return false;

    let scrolledSuccessfully = false;

    const attemptScroll = (attempts: number = 0) => {
      const verseElement = document.getElementById(`verse-${verseNumber}`);

      if (verseElement) {
        // ++ Add a small delay before calculating position and scrolling ++
        setTimeout(() => {
          document.querySelectorAll('.highlighted-verse').forEach(el => {
            el.classList.remove('highlighted-verse');
          });
          verseElement.classList.add('highlighted-verse');

          // ++ Calculate offset based on homework bar and controls state ++
          let headerOffset = 150; // Default offset for header
          
          // In assignment mode with minimized controls, use minimal offset
          if (this.homeworkBar.visible && this.isMainControlsMinimized) {
            headerOffset = 120; // Just enough for the header bar
            if (this.homeworkBar.minimized) {
              headerOffset += 80; // Add compact player height
            } else {
              headerOffset += 180; // Add full homework bar height
            }
          } else if (this.homeworkBar.visible) {
            // Normal assignment mode with controls visible
            if (this.homeworkBar.minimized) {
              headerOffset += 100; // Compact mode height
            } else {
              headerOffset += 200; // Full mode height
            }
          }
          
          const elementPosition = verseElement.getBoundingClientRect().top;
          const offsetPosition = elementPosition + window.scrollY - headerOffset;
          window.scrollTo({ top: offsetPosition, behavior: 'smooth' });
          // ++ End manual offset calculation ++ 

          // Update state *after* initiating scroll (or slightly delayed)
          // Use setTimeout to ensure state update happens after scroll starts processing
          setTimeout(() => {
            this.currentVerse = verseNumber;
            // Do not update URL params here, let the scroll listener handle it if needed
          }, 50); // Small delay for state update

          // Remove highlight after scroll settles + delay
          setTimeout(() => {
            verseElement.classList.remove('highlighted-verse');
          }, 2500); // Longer highlight duration

          scrolledSuccessfully = true;
        }, 50); // 50ms delay before scrolling logic executes
        return; // Exit attemptScroll early as the timeout will handle the rest
      } else if (attempts < maxAttempts) {
        setTimeout(() => attemptScroll(attempts + 1), 100 + attempts * 50);
      } else {
        // //console.log.warn(`[scrollToVerse] Failed to find verse element ${verseNumber} after ${maxAttempts} attempts.`);
      }
    };

    attemptScroll();
    return scrolledSuccessfully;
  }

  private debouncedSavePreferences(preferences: any) {
    clearTimeout(this.debounceTimer);
    this.debounceTimer = setTimeout(() => {
        this.authService.saveUserPreferences(preferences).catch(err => {

        });
    }, this.DEBOUNCE_TIME);
  }

  private debouncedSaveHistory(location: { type: 'verse', surah: number, verse: number } | { type: 'page', page: number, surah: number }) {
    clearTimeout(this.historyDebounceTimer);
    // ++ ADD LOG: When debounce is cleared and queuing save ++

    this.historyDebounceTimer = setTimeout(async () => {
      // ++ ADD LOG: When timeout executes ++

      // --- SIMPLIFY: Pass the received 'location' object directly to the service ---
      // The authService.saveReadingHistory method already handles preparing the body
      // based on the 'type' property within the location object.
      try {
        // ++ ADD LOG: Before calling authService ++

        await this.authService.saveReadingHistory(location);
        // ++ ADD LOG: After successful call (though the service logs success/failure) ++

        // --- Keep optimistic local history update ---
        // Note: Ensure this local update logic aligns with how history is displayed
        // and how the service updates the userDataSubject. It might be better
        // to rely solely on the userDataSubject update from the service if possible
        // to avoid potential sync issues between local array and BehaviorSubject.
        // For now, let's keep the local update but be mindful of this potential conflict.
        const currentHistory = Array.isArray(this.readingHistory) ? this.readingHistory : [];
        // This local update logic seems to filter by surah for verse/page types, matching the server's upsert logic.
        // Let's keep it for now to reflect the expected history list locally before the service update propagates.
        const filteredHistory = currentHistory.filter((h): h is ReadingHistory => {
            if (typeof h !== 'object' || h === null || !('type' in h) || !(h.timestamp instanceof Date)) {
                return false;
            }
            // Filter out existing entry for the same surah
            return h.surah !== location.surah;
        });

        // Prepend the new entry
        const historyEntry = { // Create a local entry with timestamp for the local array
            ...location,
            timestamp: new Date() // Use Date object for local array consistency
        };

        this.readingHistory = [
            historyEntry as ReadingHistory, // Cast to ReadingHistory
            ...filteredHistory
        ].slice(0, 50); // Limit history size
        this.changeDetector.markForCheck(); // Update UI

      } catch (error) {
        // The authService.saveReadingHistory method now rethrows errors from the API call.
        // Catch that rethrown error here.

          // Decide how to handle UI feedback on failure (e.g., show a toast)
           this.toastService.showError('Failed to save reading history.');
          // Reverting local optimistic update is complex, might skip for now or rely on a full reload
          // if history looks inconsistent.
      }
      // --- End SIMPLIFY ---

    }, this.HISTORY_DEBOUNCE_TIME);
  }

  // Add the helper method needed by debouncedSaveHistory
  private isValidVerseForHistory(surah: number, verse: number): boolean {
    // Basic validation, adjust if needed based on QuranService data
    return (
      Number.isInteger(surah) &&
      Number.isInteger(verse) &&
      surah >= 1 &&
      surah <= 114 &&
      verse >= 1 &&
      // Optional: Check against actual verse count for the surah if available
      // verse <= (this.quranService.getVerseCountForSurah(surah) || 999)
      true // Placeholder for now
    );
  }

  // Bookmark methods
  public isBookmarked(verseNumber: number): boolean {
    if (!this.bookmarks || !Array.isArray(this.bookmarks) || this.isMushafView) {
      // In Mushaf view, this method shouldn't be used for page check
      return false;
    }
    const bookmarkToCheck = `verse:${this.currentSurah}:${verseNumber}`;
    return this.bookmarks.includes(bookmarkToCheck);
  }

  // *** NEW Method: Check if the current Mushaf page is bookmarked ***
  public isCurrentPageBookmarked(): boolean {
    if (!this.bookmarks || !Array.isArray(this.bookmarks) || !this.isMushafView) {
      // Only applicable in Mushaf view
      return false;
    }
    const bookmarkToCheck = `mushaf:${this.displayPageNumberSubject.value}`;
    return this.bookmarks.includes(bookmarkToCheck);
  }

  // *** MODIFY: Make verseNumber optional ***
  public toggleBookmark(verseNumber?: number): void { // Make parameter optional
    // Check if user is authenticated
    if (!this.isAuthenticated) {
      this.showBookmarkPrompt = true;
      return;
    }
    
    let bookmark: string;

    // Determine bookmark format based on current view
    if (this.isMushafView) {
      // *** FIX: Use displayPageNumber for Mushaf bookmarks ***
      bookmark = `mushaf:${this.displayPageNumberSubject.value}`;
    } else if (verseNumber !== undefined && this.currentSurah) { // Check if verseNumber is provided for translation view
      bookmark = `verse:${this.currentSurah}:${verseNumber}`;
    } else {

      return; // Exit if state is invalid
    }

    const currentBookmarks = Array.isArray(this.bookmarks) ? this.bookmarks : [];
    const isCurrentlyBookmarked = currentBookmarks.includes(bookmark);
    
    // Optimistically update UI
    this.bookmarks = isCurrentlyBookmarked 
      ? currentBookmarks.filter(b => b !== bookmark)
      : [...currentBookmarks, bookmark];
    // ++ ADD: Update subject immediately after optimistic update ++
    this.bookmarksSubject.next(this.bookmarks);
    // ++ END ADD ++
    
    // Save to localStorage
    try {
      const prefs = JSON.parse(localStorage.getItem('quran_reader_preferences') || '{}');
      prefs.bookmarks = this.bookmarks;
      localStorage.setItem('quran_reader_preferences', JSON.stringify(prefs));
    } catch (error) {

    }
    
    // Call appropriate server method
    const serverAction = isCurrentlyBookmarked 
      ? this.authService.removeBookmark(bookmark)
      : this.authService.addBookmark(bookmark);
    
    serverAction.pipe(
      take(1), // Take only one emission
      catchError(error => {

        // Revert local changes on error
        this.bookmarks = currentBookmarks;
        // ++ ADD: Update subject on error reversion ++
        this.bookmarksSubject.next(this.bookmarks);
        // ++ END ADD ++
        this.revertLocalStorageBookmarks(currentBookmarks);
        this.toastService.show('Failed to update bookmark');
        return EMPTY;
      })
    ).subscribe(response => {
      if (response.success) {
        this.bookmarks = response.bookmarks;
        // ++ ADD: Update subject on successful server response ++
        this.bookmarksSubject.next(this.bookmarks);
        // ++ END ADD ++
        this.toastService.show(isCurrentlyBookmarked ? 'Bookmark removed' : 'Bookmark added');
          } else {
        // Revert local changes if server fails
        this.bookmarks = currentBookmarks;
        // ++ ADD: Update subject on failure reversion ++
        this.bookmarksSubject.next(this.bookmarks);
        // ++ END ADD ++
        this.revertLocalStorageBookmarks(currentBookmarks);
        this.toastService.show(response.message || 'Failed to update bookmark');
      }
    });
  }

  private revertLocalStorageBookmarks(bookmarks: string[]) {
    try {
        const prefs = JSON.parse(localStorage.getItem('quran_reader_preferences') || '{}');
        prefs.bookmarks = bookmarks;
        localStorage.setItem('quran_reader_preferences', JSON.stringify(prefs));
    } catch (error) {

    }
  }

  private loadBookmarks(): Observable<string[]> { 
    return this.authService.getBookmarks().pipe(
      tap(bookmarks => {
        const validBookmarks = Array.isArray(bookmarks) ? bookmarks : [];
        this.bookmarks = validBookmarks; // Update the local bookmarks array
        this.bookmarksSubject.next(validBookmarks); // Emit bookmarks through the subject
        this.changeDetector.markForCheck(); // Ensure detection runs if needed
      }),
      catchError(error => {

        this.toastService.showError('Failed to load bookmarks. Some features might be limited.');
        this.bookmarks = []; // Reset local bookmarks array
        this.bookmarksSubject.next([]); // Emit empty array on error
        return of([]); // Return empty array observable to continue the stream
      })
    );
  }

  private async loadSurahs(): Promise<void> {
    try {
      // First try to load from cache
      const cachedSurahs = localStorage.getItem('quran_surahs');
      if (cachedSurahs) {
        try {
          this.surahs = JSON.parse(cachedSurahs);
          if (this.surahs.length > 0) {
            return Promise.resolve();
          }
        } catch (parseError) {

        }
      }
      
      // If no cache or cache is invalid, load from API
      
      // Create a promise that will reject after 5 seconds
      const timeoutPromise = new Promise<never>((_, reject) => {
        setTimeout(() => reject(new Error('Timeout loading surah list')), 5000);
      });
      
      // Race between the actual data fetch and the timeout
      this.surahs = await Promise.race([
        firstValueFrom(this.quranService.getSurahs()),
        timeoutPromise
      ]) as Surah[];
      
      // Cache the result
      try {
        localStorage.setItem('quran_surahs', JSON.stringify(this.surahs));
      } catch (cacheError) {

      }
      
      return Promise.resolve();
    } catch (error) {

      
      // Provide fallback data if loading fails
      if (this.surahs.length === 0) {
        // // ////////console.log.log('Using fallback surah list');
        this.surahs = [{
          number: 1,
          name: 'Al-Fatiha',
          englishName: 'The Opening',
          englishNameTranslation: 'The Opening',
          numberOfAyahs: 7
        }];
      }
      
      return Promise.resolve(); // Resolve with fallback data
    }
  }

  /**
   * Loads the data for a specific surah, including verses and translations.
   * Caches results for performance.
   * @param surahNumber The number of the surah to load.
   * @returns An observable that completes when the surah is loaded or emits null on error.
   */
 

  /**
   * Plays the audio for the entire current surah.
   * @param url The audio URL for the full surah.
   */
  private async playSurahAudio(url: string): Promise<void> {
    await this.stopAndCloseAudioPlayer(); 

    this.isPlayingFullSurah = true;
    this.currentPlayingVerse = null; // Ensure no verse is marked as playing
    
    // Ensure currentSurahDetails is up-to-date
    const surahDetails = this.surahs.find(s => s.number === this.currentSurah);
    this.currentSurahDetails = surahDetails; // Update the component property
    const surahDisplayName = surahDetails ? `${surahDetails.englishName} (${surahDetails.name})` : `Surah ${this.currentSurah}`;
    this.currentlyPlaying = `Full ${surahDisplayName}`; // Update display text

    this.isAudioLoading = true;
    this.audioPaused = false;
    this.isPlaying = true;
    this.currentAudioUrl = url;

    try {
      if (!this.audioPlayer) {
        this.audioPlayer = new Audio();
        this.setupAudioEvents();
      }

      this.audioPlayer.src = url;
      this.audioPlayer.load();
      await this.audioPlayer.play();

      this.isAudioLoading = false; // Loading complete after play starts
      // this.changeDetector.detectChanges(); // NgZone handles detection

    } catch (error) {

      this.handleAudioError(error); // Use the existing error handler
      // Reset specific full surah state
      this.isPlayingFullSurah = false;
      // General reset is handled by handleAudioError
      // this.changeDetector.detectChanges(); // NgZone handles detection
    }
    // this.changeDetector.detectChanges(); // Ensure UI update after try/catch
  }

  /**
   * Plays audio for a specific verse, generating the URL dynamically based on the currently selected reciter.
   * @param verse The QuranVerse object containing verse information.
   */
  public async playVerseAudio(verse: QuranVerse): Promise<void> {
    const verseNumber = verse.number;
    const surahNumber = this.currentSurah; // Assuming currentSurah is correct

    if (!this.selectedReciter || !surahNumber) {

      this.toastService.showError('Please select a reciter and surah first.');
      return;
    }

    // Construct the verse key (e.g., "1:7")
    const verseKey = `${surahNumber}:${verseNumber}`;

    // Construct the correct audio URL
    const correctAudioUrl = this.quranService.getVerseAudioUrl(this.selectedReciter.id, verseKey);

    if (!correctAudioUrl) {

      this.toastService.showError('Error getting audio URL for this verse.');
      return;
    }

    // Set the display text immediately
    const surahDetails = this.currentSurahDetails; // Use the already fetched details
    const surahDisplayName = surahDetails ? `${surahDetails.englishName} (${surahDetails.name})` : `Surah ${surahNumber}`;
    this.currentlyPlaying = `${surahDisplayName} - Verse ${verseNumber}`;
    // Remove immediate change detection after setting title
    // this.changeDetector.detectChanges(); 

    if (this.isPlayingReaderAudio) {
      this.readerGeneration++;
      this.isPlayingReaderAudio = false;
    }

    this.armListeningSession('verse', verseNumber, verseNumber);
    await this.playAudio(correctAudioUrl, verseNumber);
  }

  // Existing playAudio method (reverted version)
  public async playAudio(url: string, verseNumber: number | null): Promise<void> {
    if (!url) {

      this.handleAudioError('Invalid audio URL');
      return;
    }

    const isNewAudio = this.currentAudioUrl !== url; // Check if it's a new track
    if (isNewAudio) {
      this.analytics.trackRecitationPlay(this.currentSurah, verseNumber);
    }

    // *** Set minimized state based on VIEW MODE ***
    if (isNewAudio) {
        // Only start minimized if in Mushaf view
        this.isAudioPlayerMinimized = this.isMushafView; 
    } else {
        // Always expand when resuming regardless of view
        this.isAudioPlayerMinimized = false; 
    }
    // *** End state setting ***

    // 1. Set loading state immediately and trigger UI update
    this.isAudioLoading = true;
    this.audioPaused = false; // Assume playback will start
    this.currentPlayingVerse = verseNumber; // Set target verse
    // Set user-friendly display text
    const surahDetails = this.currentSurahDetails;
    const surahDisplayName = surahDetails ? `${surahDetails.englishName} (${surahDetails.name})` : `Surah ${this.currentSurah}`;
    this.currentlyPlaying = verseNumber ? `${surahDisplayName} - Verse ${verseNumber}` : `Full ${surahDisplayName}`;
    this.changeDetector.markForCheck(); // Ensure loading indicator shows

    // 2. Stop previous audio and prepare new one asynchronously
    // Use setTimeout to allow the UI to update before potentially heavy operations
    setTimeout(async () => {
      try {
        if (!this.wantsPlayback && !this.isPlayingAssignmentAudio) return;
        this.silenceCurrentAudio();

        const currentScrollY = window.scrollY;

        // If resuming the SAME audio, ensure it's expanded (already handled by bubble click)
        // if (!isNewAudio) {
        //     this.isAudioPlayerMinimized = false; 
        // }

        this.audioPlayer = new Audio(url);
        this.currentAudioUrl = url;
        this.audioPlayer.src = url; // Set src here
        this.setupAudioEvents(); 

        this.audioPlayer.load();

        clearTimeout(this.audioLoadingTimeout);
        this.audioLoadingTimeout = setTimeout(() => {
          if (this.isAudioLoading && this.audioPlayer?.networkState === HTMLMediaElement.NETWORK_LOADING) {

             this.ngZone.run(() => this.handleAudioError('Audio loading timed out'));
          }
        }, 15000);

        try {
          await this.audioPlayer.play();
        } catch (playError: any) {

           this.ngZone.run(() => {
              this.isPlaying = false;
              this.audioPaused = true;
               // Ensure state remains correct if autoplay fails
               if (isNewAudio) {
                   this.isAudioPlayerMinimized = this.isMushafView; // Re-apply based on view
               }
           });
        }

        requestAnimationFrame(() => {
          if (Math.abs(window.scrollY - currentScrollY) > 5) {
              window.scrollTo({ top: currentScrollY, behavior: 'instant' });
          }
        });
        
        this.changeDetector.markForCheck(); // Check after state changes

      } catch (error) {

        this.ngZone.run(() => this.handleAudioError('Failed to set up audio'));
      }
    }, 0); 
  }

  private setupAudioEvents(closeOnEnded = true): void {
    if (!this.audioPlayer) return;

    // Remove existing event listeners to prevent duplicates
    this.removeAudioEvents();
    this.attachPlaybackListeners(this.audioPlayer, closeOnEnded);
  }

  private attachPlaybackListeners(audio: HTMLAudioElement, closeOnEnded: boolean): void {
    audio.setAttribute('playsinline', 'true');
    audio.setAttribute('webkit-playsinline', 'true');
    audio.preload = 'auto';
    audio.loop = closeOnEnded && this.nativeLoopAllowed;
    audio.muted = this.playerMuted;

    audio.addEventListener('timeupdate', this.onTimeUpdate);
    audio.addEventListener('loadedmetadata', this.onLoadedMetadata);
    audio.addEventListener('error', this.onError);
    audio.addEventListener('pause', this.onPause);
    audio.addEventListener('play', this.onPlay);
    audio.addEventListener('waiting', this.onAudioWaiting);
    audio.addEventListener('playing', this.onAudioPlaying);
    audio.addEventListener('canplay', this.onAudioPlaying);
    if (closeOnEnded) {
      audio.addEventListener('ended', this.onEnded);
    }
    this.configureAudioSessionType();
    this.updateMediaSession();
  }

  private readonly onTimeUpdate = (): void => {
    this.ngZone.run(() => {
      if (!this.audioPlayer || !this.audioPlayer.duration || isNaN(this.audioPlayer.duration)) return; // Add NaN check
      this.currentTime = this.formatTime(this.audioPlayer.currentTime);
      this.duration = this.formatTime(this.audioPlayer.duration);
      this.progress = (this.audioPlayer.currentTime / this.audioPlayer.duration) * 100;
      this.updateRecitingVerse(this.audioPlayer.currentTime);
      this.checkSessionDeadline();
      this.changeDetector.markForCheck(); // Ensure change detection runs
    });
  };

  private readonly onLoadedMetadata = (): void => {
    this.ngZone.run(() => {
      if (!this.audioPlayer.duration) return;
      this.duration = this.formatTime(this.audioPlayer.duration);
      this.currentTime = '0:00';
      this.progress = 0;
      this.isAudioLoading = false; // Audio metadata loaded
      clearTimeout(this.audioLoadingTimeout); // Clear timeout
      this.applyPendingSeek();
      // Fetch verse timings if playing full surah
      if (this.isPlayingFullSurah && this.currentSurah) {
        this.loadVerseTimings(this.currentSurah);
      }
    });
  };

  private readonly onEnded = (): void => {
    this.ngZone.run(() => {
      if (this.isPlayingReaderAudio || this.isPlayingAssignmentAudio) return;

      this.tickSessionClock();
      if (this.finishingCurrentUnit || this.stopAtEndOfSurahPass) {
        this.completeTimedPlayback();
        return;
      }

      if (this.repeatTarget && this.wantsPlayback && this.audioPlayer) {
        this.repeatPassesDone += 1;
        if (this.repeatPassesDone >= this.repeatTarget) {
          this.completeRepeatCount();
          return;
        }
        const audio = this.audioPlayer;
        audio.currentTime = 0;
        audio.play().catch(() => this.scheduleResume(audio));
        this.changeDetector.markForCheck();
        return;
      }

      // Native loop normally swallows `ended`. This covers a repeat that was
      // turned on after the element was created, without cutting the verse.
      if (this.wantsPlayback && this.isRepeatEnabled && !this.intentionalPause && this.audioPlayer) {
        const audio = this.audioPlayer;
        audio.currentTime = 0;
        audio.play().catch(() => this.scheduleResume(audio));
        return;
      }

      this.endActivePlay('completed');
      this.isPlaying = false;
      this.audioPaused = true;
      this.progress = 0;
      this.currentTime = '0:00';
      this.currentPlayingVerse = null;
      this.currentRecitingVerse = null;
      this.stopAndCloseAudioPlayer();
      this.changeDetector.markForCheck();
    });
  };

  private readonly onError = (): void => {
    this.ngZone.run(() => {
      const audio = this.audioPlayer;
      const code = audio?.error?.code;
      const fatal = code === MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED || code === MediaError.MEDIA_ERR_DECODE;
      if (!fatal && this.wantsPlayback && !this.intentionalPause && audio && !this.suppressResume) {
        this.scheduleResume(audio);
        return;
      }
      this.handleAudioError('Error occurred during playback');
    });
  };

  private readonly onPause = (): void => {
    this.ngZone.run(() => {
      if (this.suppressResume) return;
      const audio = this.audioPlayer;
      const interrupted = this.wantsPlayback && !this.intentionalPause && !!audio && !audio.ended;
      if (interrupted) {
        this.scheduleResume(audio);
        return;
      }
      this.isPlaying = false;
      this.audioPaused = true;
      if (this.intentionalPause) this.freezeListeningTimer();
      try {
        if ('mediaSession' in navigator) navigator.mediaSession.playbackState = 'paused';
      } catch { /* lock screen is optional */ }
      this.changeDetector.markForCheck();
    });
  };

  private readonly onPlay = (): void => {
    this.ngZone.run(() => {
      this.isPlaying = true;
      this.audioPaused = false;
      this.audioRecovering = false;
      this.resumeBlocked = false;
      this.resumeAttempt = 0;
      this.cancelResumeLoop();
      this.notePlaybackStarted();
      this.ensureAudioKeepAlive();
      this.updateMediaSession();
      this.changeDetector.markForCheck();
    });
  };

  private readonly onAudioWaiting = (): void => {
    this.ngZone.run(() => {
      this.isAudioLoading = true;
      this.changeDetector.markForCheck();
    });
  };

  private readonly onAudioPlaying = (): void => {
    this.ngZone.run(() => {
      this.isAudioLoading = false;
      this.audioRecovering = false;
      this.resumeBlocked = false;
      this.changeDetector.markForCheck();
    });
  };

  private applyPendingSeek(): void {
    const target = this.pendingSeekSec;
    const audio = this.audioPlayer;
    if (target == null || !audio || !Number.isFinite(audio.duration) || !audio.duration) return;
    this.pendingSeekSec = null;
    // Land slightly before the saved spot so the listener hears where they were.
    const time = Math.max(0, Math.min(target - 2, audio.duration - 1));
    if (time <= 0) return;
    audio.currentTime = time;
    this.currentTime = this.formatTime(time);
    this.progress = (time / audio.duration) * 100;
  }

  seekAudio(event: Event): void {
    if (!this.audioPlayer || isNaN(this.audioPlayer.duration)) return;

    const input = event.target as HTMLInputElement;
    let value = Number(input.value);
    if (this.sessionSpansPasses && this.repeatTarget) {
      const perPass = 100 / this.repeatTarget;
      const pass = Math.min(this.repeatTarget - 1, Math.floor(value / perPass));
      this.repeatPassesDone = pass;
      value = ((value - pass * perPass) / perPass) * 100;
    }
    const time = (value / 100) * this.audioPlayer.duration;
    this.audioPlayer.currentTime = time;

    // Update UI immediately within seek
    this.ngZone.run(() => {
      this.progress = value;
      this.currentTime = this.formatTime(time);
    });
  }

  private formatTime(time: number): string {
    if (isNaN(time) || !Number.isFinite(time)) return '0:00';
    const totalSeconds = Math.floor(Math.max(0, time));
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    if (hours > 0) return `${hours}:${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
    return `${minutes}:${seconds.toString().padStart(2, '0')}`;
  }

  // Update the stopAndCloseAudioPlayer method
  async stopAndCloseAudioPlayer() {
    this.endActivePlay('stopped');
    this.wantsPlayback = false;
    this.intentionalPause = true;
    this.cancelResumeLoop();
    this.stopSessionClock();
    this.readerGeneration++;
    this.isPlayingReaderAudio = false;
    this.listenRemainingLabel = '';
    this.finishingCurrentUnit = false;
    this.stopAtEndOfSurahPass = false;
    this.audioRecovering = false;
    this.releaseAudioFocus();
    this.suppressResume = true;
    try {
      if (this.audioPlayer) {
        try {
          this.removeAudioEvents();
          await this.audioPlayer.pause();
          this.audioPlayer.currentTime = 0;
          this.audioPlayer.removeAttribute('src');
        } catch (e) {

        }
      }
      
      this.isPlaying = false;
      this.audioPaused = true;
      this.currentPlayingVerse = null;
      this.currentlyPlaying = '';
      this.currentAudioUrl = null;
      this.progress = 0;
      this.currentTime = '0:00';
      this.duration = '0:00';
      
      // this.changeDetector.detectChanges(); // NgZone handles detection
      
      if (this.isPlayingFullSurah) {
        this.stopFullSurah();
      }
    } catch (error) {

    } finally {
      this.suppressResume = false;
    }
  }

  // Add back the missing methods
  

  private isCurrentlyDark(): boolean {
    return this.isDarkMode
      || (typeof document !== 'undefined' && document.documentElement.classList.contains('dark'));
  }

  private readStoredReaderPreferences(): any {
    try {
      const raw = localStorage.getItem('quran_reader_preferences');
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  }

  private applyTajweedPreference(prefs: any = this.preferences): void {
    const stored = prefs || {};
    this.tajweedEnabled = this.isCurrentlyDark()
      ? stored.tajweedEnabledDark === true
      : stored.tajweedEnabled !== false;
  }

  private savePreferences() {
    try {
        // Get current URL state first
        const currentUrl = new URL(window.location.href);
        const urlParams = new URLSearchParams(currentUrl.search);
        
        // Conditionally build lastState
        const lastStateObject = this.isMushafView
          ? { // Mushaf State
              lastMushafPage: this.currentPage || this.FIRST_PAGE,
              isMushafView: true,
              isMainControlsMinimized: this.isMainControlsMinimized,
              timestamp: new Date().toISOString()
            }
          : { // Translation State
              lastTranslationSurah: this.currentSurah || 1,
              lastTranslationVerse: this.currentVerse || 1,
              isMushafView: false,
              isMainControlsMinimized: this.isMainControlsMinimized,
              timestamp: new Date().toISOString()
            };

        // Prepare preferences to save, including the built lastState and urlState
        const storedPrefs = this.readStoredReaderPreferences();
        const prefsToSave = {
            selectedReciter: this.selectedReciter?.id,
            selectedTranslation: this.selectedTranslation,
            fontSize: this.fontSize,
            tajweedEnabled: this.isCurrentlyDark()
              ? storedPrefs.tajweedEnabled !== false
              : this.tajweedEnabled,
            tajweedEnabledDark: this.isCurrentlyDark()
              ? this.tajweedEnabled
              : storedPrefs.tajweedEnabledDark === true,
            // readingHistory is handled separately
            lastState: lastStateObject, // Assign the conditionally built object
            urlState: { // urlState uses urlParams defined above
                mode: urlParams.get('mode') || 'translation',
                translation: urlParams.get('translation') || this.selectedTranslation,
                reciter: urlParams.get('reciter') || this.selectedReciter?.id,
                surah: urlParams.get('surah') || this.currentSurah,
                verse: urlParams.get('verse') || this.currentVerse,
                page: urlParams.get('page')
            }
        };

        // *** ADD LOG HERE ***

        // Save to localStorage
        localStorage.setItem('quran_reader_preferences', JSON.stringify(prefsToSave));

        // Also save current state separately for better state management
        const currentState = {
            mode: prefsToSave.urlState.mode,
            translation: prefsToSave.urlState.translation,
            reciter: prefsToSave.urlState.reciter,
            surah: prefsToSave.urlState.surah,
            verse: prefsToSave.urlState.verse,
            page: prefsToSave.urlState.page,
            timestamp: new Date().toISOString()
        };
        localStorage.setItem('quran_reader_state', JSON.stringify(currentState));

        // Save to server if authenticated
        this.authService.isAuthenticated().then(isLoggedIn => {
            if (isLoggedIn) {
                this.authService.saveUserPreferences(prefsToSave).catch((error: { status?: number }) => {
                    if (error?.status !== 429) { // Avoid logging rate limit errors

                    }
                });
            }
        });
    } catch (error) {

    }
  }

  private async loadTranslationsData(): Promise<any[]> {
    if (this.translations.length === 0) {
      try {
        this.translations = await firstValueFrom(this.quranService.getTranslations());
      } catch (error) {

      }
    }
    return this.translations;
  }

  private async loadRecitersData(): Promise<Reciter[]> {
    if (this.reciters.length === 0 && this.quranService.reciters?.length > 0) {
      this.reciters = this.quranService.reciters.map(reciter => ({
        ...reciter,
        surahIdentifier: reciter.identifier
      }));
      if (this.reciters.length > 0 && !this.selectedReciter) {
        this.selectedReciter = this.reciters[0];
      }
    }
    return this.reciters;
  }

  private themeInitialized = false;
  
  private checkDarkMode() {
    // Subscribe to theme changes from ThemeService
    this.themeService.currentTheme$.pipe(
      takeUntil(this.destroy$)
    ).subscribe(theme => {
      const wasDarkMode = this.isDarkMode;
      this.isDarkMode = theme === 'dark';

      if (this.themeInitialized && wasDarkMode !== this.isDarkMode) {
        if (this.isDarkMode) {
          this.tajweedEnabled = false;
          this.savePreferences();
        }
        // Set a flag in sessionStorage to prevent infinite reload loop
        const reloadFlag = sessionStorage.getItem('theme-reload-flag');
        if (!reloadFlag) {
          sessionStorage.setItem('theme-reload-flag', 'true');
          // Small delay to ensure theme is saved before reload
          setTimeout(() => {
            window.location.reload();
          }, 100);
        }
      } else {
        // Mark as initialized after first check
        this.themeInitialized = true;
        // Clear the reload flag on successful load
        sessionStorage.removeItem('theme-reload-flag');
      }
      
      // Trigger change detection
      this.changeDetector.detectChanges();
    });
  }

  private setupViewMode() {
    const queryParams = new URLSearchParams(window.location.search);
    const modeParam = queryParams.get('mode');
    
    if (modeParam) {
      this.isMushafView = modeParam === 'mushaf';
     } else {
      // Default to translation view if no mode is specified
      this.isMushafView = false;
    }
    
    localStorage.setItem('quran_view_mode', this.isMushafView ? 'mushaf' : 'translation');
  }

  private async loadFonts(): Promise<boolean> {
    try {
      const googleFonts = [
        'Scheherazade New',
        'Noto Naskh Arabic',
        'Amiri'
      ];
      
      googleFonts.forEach(fontName => {
        const element = document.createElement('span');
        element.style.fontFamily = fontName;
        element.style.visibility = 'hidden';
        element.textContent = 'ﷺ';
        document.body.appendChild(element);
        
        setTimeout(() => {
          document.body.removeChild(element);
        }, 1000);
      });
      
      return true;
    } catch (error) {

      return false;
    }
  }

  async ngOnDestroy(): Promise<void> { // Make ngOnDestroy async
    this.teardownPlaybackGuards();
    // Stop audio and clear timers/intervals
    this.stopAndCloseAudioPlayer();
    // Removed: Fix 1: Call clearTokenRefreshTimer from authService - This is a private method
    // this.authService.clearTokenRefreshTimer(); // REMOVED
    if (this.verseCheckInterval) {
      clearInterval(this.verseCheckInterval);
    }
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
    }
    if (this.historyDebounceTimer) {
      clearTimeout(this.historyDebounceTimer);
    }
    if (this.urlUpdateTimeoutId) {
       clearTimeout(this.urlUpdateTimeoutId);
    }
    if (this.mobileBarHideTimeout) {
        clearTimeout(this.mobileBarHideTimeout);
    }
    if (this.scrollDebounceTimer) { // Clear scroll debounce timer
        clearTimeout(this.scrollDebounceTimer);
    }

    // --- Remove scroll listener --- //
    // Need to remove the exact same function reference that was added
    // Assuming debouncedScrollHandler is a class property initialized in ngOnInit/constructor
    if (this.debouncedScrollHandler) { // Check if property exists
        window.removeEventListener('scroll', this.debouncedScrollHandler);
        // ////////console.log.log('[QuranReader ngOnDestroy] Scroll listener removed.');
    }

    // Unsubscribe from subscriptions
    if (this.pageSubscription) {
      this.pageSubscription.unsubscribe();
    }
    if (this.loadSurahSubscription) {
        this.loadSurahSubscription.unsubscribe();
    }
    if (this.routeParamsSub) {
        this.routeParamsSub.unsubscribe();
    }
    this.destroy$.next();
    this.destroy$.complete();

    // Clear ViewChildren (if necessary, Angular usually handles this)
    // Example: if you have dynamic children, clean them up here

    // Save current state on destroy if user is logged in (optional, maybe save on exit/idle instead)
    // Consider saving current surah/verse/page/mode here
     const currentUser = this.authService.getCurrentUser();
     if (currentUser) {
         // Save current reading state (surah, verse, page, mode)
         const lastState = {
             isMushafView: this.isMushafView,
             lastTranslationSurah: this.currentSurah,
             lastTranslationVerse: this.currentVerse,
             // Save the actual page number for Mushaf view
             lastMushafPage: this.currentPage,
             isMainControlsMinimized: this.isMainControlsMinimized,
             timestamp: new Date()
         };
         // Use debouncedSavePreferences if available, otherwise save directly
         if (this.debouncedSavePreferences) {
             // Fix 2: Pass the lastState object to debouncedSavePreferences
             this.debouncedSavePreferences(lastState);
         } else {
             this.authService.saveUserPreferences({ lastState }).catch(err => {

             });
         }
     }

    // --- Save final HISTORY entry --- 
    if (this.user && this.isValidVerseForHistory(this.currentSurah, this.currentVerse)) {
         // ////////console.log.log(`[QuranReader ngOnDestroy] Saving final HISTORY entry S:${this.currentSurah} V:${this.currentVerse}`);
         try {
             // Call service directly, bypass debounce for immediate save on destroy
             await this.authService.saveReadingHistory({ type: 'verse', surah: this.currentSurah, verse: this.currentVerse }); // Await history save
             // ////////console.log.log('[QuranReader ngOnDestroy] Final HISTORY entry save successful.');
         } catch (error) {

         }
    } else {
        // ////////console.log.log('[QuranReader ngOnDestroy] Skipping final HISTORY entry save (no user or invalid verse).');
    }

    // --- Save final PREFERENCES state (including lastState) --- 
    // ////////console.log.log('[QuranReader] Saving final preferences on destroy...');
    try {
        await this.savePreferences(); // Await preferences save
        // ////////console.log.log('[QuranReader ngOnDestroy] savePreferences() finished.');
    } catch (error) {

        // Decide if we need to handle this error differently, 
        // but proceed with cleanup regardless.
    }

    // Stop audio playback and remove listeners
    if (this.audioPlayer) {
      this.audioPlayer.pause();
      // ** ADDED: Remove listeners before clearing source **
      this.removeAudioEvents(); 
      // ** CHANGED: Use removeAttribute instead of empty string **
      this.audioPlayer.removeAttribute('src'); 
    }
    // Clear timers
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    if (this.historyDebounceTimer) clearTimeout(this.historyDebounceTimer);
    if (this.audioLoadingTimeout) clearTimeout(this.audioLoadingTimeout);
    if (this.urlUpdateTimeoutId) clearTimeout(this.urlUpdateTimeoutId);
  }

  // === Initialization & State Management ===

  // Scroll handler - Re-enabled and simplified
  // @HostListener('window:scroll', ['$event'])
  // onScroll() {
  //    // ALL CODE THAT WAS PREVIOUSLY HERE
  // }
  // --- END OF REMOVAL --- 

  private handleAudioError(error?: any) {
    this.wantsPlayback = false;
    this.intentionalPause = true;
    this.cancelResumeLoop();
    this.stopSessionClock();
    this.isPlaying = false;
    this.audioPaused = true;
    this.currentPlayingVerse = null;
    this.currentlyPlaying = '';
    
    if (this.isPlayingFullSurah) {
      this.stopFullSurah();
    }
    
    if (this.audioPlayer) {
      try {
        this.audioPlayer.pause();
        this.audioPlayer.currentTime = 0;
        this.audioPlayer.removeAttribute('src');
      } catch (e) {

      }
    }
    
    this.toastService.showError('Error playing audio. Please try again.');
  }

  public stopFullSurah(): void {
    this.isPlayingFullSurah = false;
    this.currentVerseIndex = 0;
    this.stopAndCloseAudioPlayer();
  }

  private updateCurrentSurah(pageNumber: number) {
    const displayPage = this.actualToDisplayPage(pageNumber);
    let foundSurah: number | null = null;
    let latestStartPage = -1;

    Object.entries(this.quranFlash.surahPageMap).forEach(([surahStr, startPage]) => {
      const surahNum = parseInt(surahStr);
      const surahStartPage = this.quranFlash.actualToDisplayPage(startPage);
      
      if (surahStartPage <= displayPage && surahStartPage > latestStartPage) {
        foundSurah = surahNum;
        latestStartPage = surahStartPage;
      }
    });

    if (foundSurah) {
      this.currentSurah = foundSurah;
      this.selectedSurah = foundSurah; // <-- Add this line to sync dropdown
      const surahDetails = this.surahs.find(s => s.number === foundSurah);
      if (surahDetails) {
        this.currentSurahDetails = surahDetails;
        this.surahName = surahDetails.name;
      }
      this.changeDetector.markForCheck(); // Ensure UI update
    }
  }

  private updateUrlParams(replaceUrlOverride: boolean = false): void {
    // Debounce URL updates to prevent excessive history entries
    if (this.urlUpdateTimeoutId) {
      clearTimeout(this.urlUpdateTimeoutId);
    }

    const debounceTime = 500; // Use a reasonable debounce time

    this.urlUpdateTimeoutId = setTimeout(() => {
      const currentDisplayPage = this.isMushafView ? this.actualToDisplayPage(this.currentPage) : null;
      const currentSurahForUrl = this.isMushafView ? (this.getSurahFromPage(this.currentPage) || this.currentSurah) : this.currentSurah;

      const params: any = {
        mode: this.isMushafView ? 'mushaf' : 'translation',
        translation: this.selectedTranslation,
        reciter: this.selectedReciter?.id,
        surah: currentSurahForUrl // Use the determined Surah for the URL
      };

      // Conditionally add/remove verse and page
      if (!this.isMushafView) {
        if (this.currentVerse && this.currentVerse > 0) {
          params.verse = this.currentVerse;
          // Save reading history when verse changes in translation mode
          this.debouncedSaveHistory({ type: 'verse', surah: currentSurahForUrl, verse: this.currentVerse });
        }
        delete params.page; // Ensure page is removed in translation mode
      } else {
        if (currentDisplayPage) {
          params.page = currentDisplayPage; // Use the determined display page
          // Save reading history when page changes in mushaf mode
          this.debouncedSaveHistory({ type: 'page', page: this.currentPage, surah: currentSurahForUrl });
        }
        delete params.verse; // Ensure verse is removed in mushaf mode
      }

      // Only use replaceUrl for scroll updates or when explicitly requested
      const shouldReplaceUrl = replaceUrlOverride || false;

      this.router.navigate([], {
        relativeTo: this.route,
        queryParams: params,
        queryParamsHandling: 'merge',
        replaceUrl: shouldReplaceUrl
      });
    }, debounceTime);
  }

  selectTafsir(tafsirId: string): void {
    this.selectedTafsir = tafsirId;
    if (this.selectedVerse) {
      this.showTafsir(this.selectedVerse);
    }
    this.updateUrlParams();
  }

   // Inside QuranReaderComponent class in quran-reader.component.ts

   showTafsir(verse: QuranVerse) {

 
     // --- Step 1: Always set selected verse and fetch Tafsir --- 
     this.selectedVerse = verse;
     const surahNum = typeof this.currentSurah === 'string' ? parseInt(this.currentSurah, 10) : this.currentSurah;
 
     if (isNaN(surahNum)) {

       this.tafsir = 'Error: Invalid surah number.';
       this.isLoading = false; // Ensure loading stops
       this.isTafsirModalOpen = true; // Open Tafsir modal to show error
       this.changeDetector.markForCheck();
       return; // Exit if surah number is invalid
     }
 
     this.isLoading = true;
     this.tafsir = ''; // Clear previous tafsir
     this.isTafsirModalOpen = true; // Open Tafsir modal immediately (shows spinner)
     this.changeDetector.markForCheck();
 
     this.quranService.getTafsir(surahNum, verse.number, this.selectedTafsir)
       .pipe(finalize(() => {
         this.isLoading = false;
         this.isTafsirModalOpen = true; 
         this.changeDetector.markForCheck(); 
       }))
       .subscribe({
         next: (response) => {
           this.tafsir = response?.text || 'Tafsir not available for this selection.';
         },
         error: (error) => {
           console.error('Error loading tafsir:', error);
           this.tafsir = 'Error loading tafsir. Please try again later.';
         }
       });
   }

  closeTafsirModal(): void { 
      this.isTafsirModalOpen = false; // Use the new flag
      this.selectedVerse = undefined;
      this.tafsir = '';
      this.changeDetector.markForCheck();
  }

  // Search related methods
  public onSearchInput(): void {
    if (this.searchQuery) {
      this.isSearching = true;
      this.quranService.searchQuran(this.searchQuery).subscribe({
        next: (response) => {
          this.searchSuggestions = response.suggestions;
          this.showSuggestions = true;
          this.isSearching = false;
        },
        error: (error) => {

          this.isSearching = false;
        }
      });
    } else {
      this.searchSuggestions = [];
      this.showSuggestions = false;
    }
  }

  // Navigation methods
  public selectSurah(surahNumber: number): void {
    // ++ LOG ++ Check if this is being called unexpectedly
    // ////////console.log.log(`[selectSurah ENTRY] Called with surahNumber: ${surahNumber}. Current state: this.currentSurah=${this.currentSurah}, this.selectedSurah=${this.selectedSurah}`);
    if (!surahNumber || surahNumber === this.currentSurah) return; // Don't reload if same surah

    this.analytics.trackQuranRead(surahNumber, 1, this.isMushafView ? 'mushaf' : 'translation');

    // ////////console.log.log(`[selectSurah] Changing to Surah ${surahNumber}`);

    // --- Immediate State Updates ---
    this.currentSurah = surahNumber;
    this.selectedSurah = surahNumber; // Ensure dropdown selection is updated
    this.currentVerse = 1; // Reset verse to 1 when changing surah

    // Stop any ongoing audio playback
    this.stopAndCloseAudioPlayer(); 
    // --- End Immediate State Updates ---

    // Save preferences (debounced) with the selected surahNumber
    this.debouncedSavePreferences({ lastState: { lastTranslationSurah: surahNumber, lastTranslationVerse: 1, isMushafView: this.isMushafView } });

    // Update URL parameters immediately
    this.updateUrlParams();

    // --- Load Content Based on View Mode ---
    if (this.isMushafView) {
      const surahStartPage = this.quranFlash.surahPageMap[surahNumber];
      if (surahStartPage) {
        this.currentPage = surahStartPage;
        this.displayPageNumberSubject.next(this.actualToDisplayPage(surahStartPage));
        // Load the mushaf page (this will also handle URL update for page number)
        this.loadMushafPage(this.currentPage);
        this.changeDetector.markForCheck(); // Mark for check after initiating load
      } else {

         this.currentPage = this.FIRST_PAGE;
         this.displayPageNumberSubject.next(1);
         this.loadMushafPage(this.currentPage);
         this.changeDetector.markForCheck(); // Mark for check after initiating load
      }
    } else {
      // For translation view, load the verses
      this.loadSurah(surahNumber).subscribe({
          // Optional: Add next/error handlers if specific actions needed after load
          next: () => {
            this.changeDetector.markForCheck(); // Mark for check after async load completes
          },
          error: (err) => {

            this.changeDetector.markForCheck(); // Mark for check even on error to update UI state
          }
      });
    }
    
    // ++ ADD: Explicitly save history for verse 1 or current page ++
    if (this.isMushafView) {
      this.debouncedSaveHistory({ type: 'page', page: this.currentPage, surah: this.currentSurah });
    } else {
      this.debouncedSaveHistory({ type: 'verse', surah: surahNumber, verse: 1 }); // Fix: Use surahNumber parameter here
    }

    // ++ ADD: Automatically close controls ++
    if (!this.isMainControlsMinimized) {
      this.isMainControlsMinimized = true;
    }
    this.isPopupOpen = false; // Ensure popup is closed too
    this.changeDetector.markForCheck();
    // ++ END ADD ++

    // ////////console.log.log(`[selectSurah EXIT] Finished processing for surahNumber: ${surahNumber}. Current state: this.currentSurah=${this.currentSurah}`);
  }

  public goToVerse(verseNumber: number, surahNumber?: number): void {
    this.isMushafView = false; // Ensure translation view is active
    const targetSurah = surahNumber || this.currentSurah;

    if (targetSurah !== this.currentSurah) {
      // Need to load the new surah first
      this.loadSurah(targetSurah).subscribe({
        next: () => {
          // Update state AFTER loading is successful
          this.currentSurah = targetSurah;
          this.selectedSurah = targetSurah; // <-- Update dropdown selection
          this.currentVerse = verseNumber;
          this.updateUrlParams(); // Update URL
          // Use setTimeout to ensure DOM is updated after surah load
          setTimeout(() => this.scrollToVerse(verseNumber), 150);
        },
        error: (err) => {

          this.toastService.showError(`Failed to load Surah ${targetSurah}`);
        }
      });
    } else {
      // Surah is already loaded, just update verse and scroll
      this.currentVerse = verseNumber;
      this.updateUrlParams(); // Update URL
      // Use setTimeout just in case
      setTimeout(() => this.scrollToVerse(verseNumber), 50);
      // ++ ADD: Explicitly save history for the target verse ++
      this.debouncedSaveHistory({ type: 'verse', surah: targetSurah, verse: verseNumber }); 
    }
    this.showSuggestions = false; // Hide search suggestions if open
    this.changeDetector.markForCheck(); // Ensure UI updates
    // ++ ADD: Update lastTranslation state ++ 
    this.lastTranslationSurah = targetSurah;
    this.lastTranslationVerse = verseNumber;
  }

  // Audio control methods
  public onReciterChange(event: Event): void {
    const reciterId = Number((event.target as HTMLSelectElement).value);
    const validReciterId = this.validateReciterId(reciterId);
    const newReciter = this.reciters.find(r => r.id === validReciterId);
    
    // Only update if we found a valid reciter
    if (newReciter) {
      this.selectedReciter = newReciter;
      
      // Stop any currently playing audio
      if (this.isPlaying) {
        this.stopAndCloseAudioPlayer();
      }

      // Save preferences (debounced)
        this.debouncedSavePreferences({ lastState: { lastTranslationSurah: this.currentSurah, lastTranslationVerse: 1, isMushafView: this.isMushafView } });

      // Update URL parameters immediately
      this.updateUrlParams();

      // Load verses in background
      if (this.currentSurah) {
        this.loadVersesInBackground(this.currentSurah);
      }
    } else {

    }
  }

  private getCachedVerses(surahNumber: number, reciterId: number): any[] | null {
    const cacheKey = `${surahNumber}-${reciterId}`;
    const cached = this.versesCache.get(cacheKey);
    
    if (cached && Date.now() - cached.timestamp < this.CACHE_DURATION) {
      return cached.verses;
    }
    return null;
  }

  private setCachedVerses(surahNumber: number, reciterId: number, verses: any[]): void {
    const cacheKey = `${surahNumber}-${reciterId}`;
    this.versesCache.set(cacheKey, {
      verses: verses,
      timestamp: Date.now()
    });
  }

  private loadVersesInBackground(surahNumber: number): void {
    if (!surahNumber) return;

    // Show subtle loading indicator
    const loadingIndicator = document.getElementById('loading-indicator');
    if (loadingIndicator) {
      loadingIndicator.style.opacity = '0.3';
    }

    this.loadSurahSubscription?.unsubscribe();
    this.loadSurahSubscription = this.loadSurah(surahNumber).subscribe({
      next: () => {
        // Optional: Add logic after surah change load completes
        this.updateUrlParams(); // Update URL after successful load
        // Ensure isLoading is handled within loadSurah itself
      },
      error: (err) => {
        // Ensure isLoading is handled within loadSurah itself
      }
    });
  }

  public playFullSurah(): void {
    if (!this.currentSurah || !this.selectedReciter) {

      this.toastService.showError('Cannot play audio: Surah or Reciter not selected.');
      return;
    }

    const surahAudioUrl = this.quranService.getSurahAudioUrl(this.currentSurah, this.selectedReciter.id);
    if (!surahAudioUrl) {
      this.toastService.showError('Could not get audio URL for this Surah/Reciter combination.');
      return;
    }

    if (this.isPlayingReaderAudio) {
      this.readerGeneration++;
      this.isPlayingReaderAudio = false;
    }
    this.isPlayingFullSurah = true; // Set the flag before playing
    this.armListeningSession('surah', 1, null);
    this.playAudio(surahAudioUrl, null); // Pass null for verseNumber

    // ++ ADD: Close/Minimize Controls ++
    if (!this.isMobile) {
      this.isMainControlsMinimized = true; // Minimize on desktop
    }
    this.isPopupOpen = false; // Close popup if open on mobile/desktop
    this.changeDetector.markForCheck(); // Ensure UI reflects closed controls
  }

  public toggleRepeat(): void {
    this.repeatTarget = null;
    this.isRepeatEnabled = !this.isRepeatEnabled;
    if (this.audioPlayer && !this.isPlayingReaderAudio) {
      this.audioPlayer.loop = this.nativeLoopAllowed;
    }
    if (this.isRepeatEnabled && this.wantsPlayback) {
      this.sessionPendingRemember = true;
      this.notePlaybackStarted();
    }
    this.changeDetector.markForCheck();
  }

  public skipBackward(): void {
    if (this.audioPlayer) {
      this.audioPlayer.currentTime = Math.max(0, this.audioPlayer.currentTime - 10);
    }
  }

  public togglePlay(): void {
    if (!this.audioPlayer) return;
    if (this.audioPaused || this.audioPlayer.paused) {
      this.markUserPlaying();
      this.audioPlayer.play().catch(err => {
        if (err?.name === 'NotAllowedError') {
          this.resumeBlocked = true;
          this.audioRecovering = true;
          this.changeDetector.markForCheck();
          return;
        }
        this.handleAudioError(err);
      });
    } else {
      this.markUserPaused();
      this.audioPlayer.pause();
    }
    // This method should NOT close the player
  }

  public skipForward(): void {
    if (this.audioPlayer) {
      this.audioPlayer.currentTime = Math.min(
        this.audioPlayer.duration,
        this.audioPlayer.currentTime + 10
      );
    }
  }

  // UI interaction methods
  public toggleView(): void {
    // Prevent re-entry if already processing
    if (this.isTogglingView) {
      return;
    }
    this.isTogglingView = true;

    const targetMushafView = !this.isMushafView;

    // Stop any audio playback
    this.stopAndCloseAudioPlayer(); // Assuming this method exists and works

    // --- Save current state BEFORE switching --- 
    if (this.isMushafView) {
        this.lastMushafPage = this.currentPage || this.FIRST_PAGE;
    } else {
        this.lastTranslationSurah = this.currentSurah || 1;
        this.lastTranslationVerse = this.currentVerse || 1;
    }

    // Prepare query parameters - Start building params object
    const params: any = {
      mode: targetMushafView ? 'mushaf' : 'translation',
      translation: this.selectedTranslation,
      reciter: this.selectedReciter?.id
    };

    let loadObservable: Observable<any>;

    if (targetMushafView) {
      // --- Switching TO Mushaf View --- 
      // Use selectedSurah as the source of truth for the last active surah
      // const surahToStore = this.selectedSurah || this.currentSurah || 1; 
      // If we just selected a surah, the relevant verse is likely 1
      // const verseToStore = this.currentVerse || 1; // Default to 1 if undefined

      // ////////console.log.log(`[toggleView] Switching TO Mushaf. Storing state S:${surahToStore}, V:${verseToStore} (Derived from selectedSurah/currentVerse)`);
      // this.lastTranslationSurah = surahToStore;
      // this.lastTranslationVerse = verseToStore; 

      // Find the starting page for the surah we are storing
      // const surahStartPage = this.quranFlash.surahPageMap[surahToStore];
      // let pageToLoad: number;
      // if (surahStartPage) {
      //   pageToLoad = surahStartPage;
      // } else {
      //   pageToLoad = this.FIRST_PAGE;
      // }
      // -- Load the last known Mushaf page -- 
      let pageToLoad = this.lastMushafPage || this.FIRST_PAGE;
      // Ensure it's within valid range (e.g., if saved pref was bad)
      pageToLoad = Math.max(this.FIRST_PAGE, Math.min(pageToLoad, this.LAST_PAGE));
      
      // Update component state for Mushaf view
      this.currentPage = pageToLoad;
      this.displayPageNumberSubject.next(this.actualToDisplayPage(pageToLoad));
      params.page = this.displayPageNumberSubject.value; // Add page to params
      // Set surah param based on the actual page's surah, not the stored one
      params.surah = this.currentSurah;     

      // ++ ADD: Automatically close controls when switching TO Mushaf ++
      if (!this.isMainControlsMinimized) {
        this.isMainControlsMinimized = true;
      }
      this.isPopupOpen = false; // Ensure popup is closed too
      this.changeDetector.markForCheck(); // Add check here too
      // ++ END ADD ++

      // Set up the loading operation
      loadObservable = from(this.loadMushafPage(this.currentPage, true)); 

    } else {
      // --- Switching TO Translation View ---
      // ////////console.log.log(`[toggleView] Switching TO Translation. Restoring state S:${this.lastTranslationSurah}, V:${this.lastTranslationVerse}`);
      // Restore state from stored values
      const restoredSurah = this.lastTranslationSurah || 1;
      const restoredVerse = this.lastTranslationVerse || 1;
      // ////////console.log.log(`[toggleView] Restoring Translation state: S${restoredSurah} V${restoredVerse}`);
      
      this.currentSurah = restoredSurah;
      this.selectedSurah = restoredSurah; // Sync dropdown
      this.currentVerse = restoredVerse;
      
      this.changeDetector.markForCheck(); // Ensure dropdown updates

      // Build params object specifically for this navigation
      params.surah = restoredSurah;
      params.verse = restoredVerse;
      delete params.page; // Explicitly remove page param for translation view

      // Set up the loading operation
      loadObservable = this.loadSurah(restoredSurah || 1).pipe(
        tap(() => {
          // Scroll after surah loads
          setTimeout(() => this.scrollToVerse(restoredVerse), 150); 
        })
      ); 
    }

    // --- Execute State Change and Loading --- 
    this.isMushafView = targetMushafView; // Update the view flag AFTER preparing the load
    this.changeDetector.markForCheck();

    loadObservable.pipe(
      finalize(() => {
        this.isTogglingView = false; // Re-enable toggling
        
        // ** Rebuild params just before navigating to ensure correct state **
        const finalParams: any = {
            mode: this.isMushafView ? 'mushaf' : 'translation',
            translation: this.selectedTranslation,
            reciter: this.selectedReciter?.id,
            surah: this.currentSurah // Use final component state
        };
        if (this.isMushafView) {
            finalParams.page = this.displayPageNumberSubject.value;
        } else {
            finalParams.verse = this.currentVerse; 
        }

        // Signal to ngOnInit subscription to ignore the upcoming change caused by this navigation
        this.ignoreNextQueryParamChange = true;

        // Update URL after loading completes
        this.router.navigate([], {
          relativeTo: this.route,
          queryParams: finalParams, // Use freshly built params
          replaceUrl: true
        });
        this.changeDetector.markForCheck(); // Final check
        this.savePreferences(); // Save state after successful toggle and load
      })
    ).subscribe({
      next: () => {
      },
      error: (err) => {

        this.isTogglingView = false; // Ensure flag is reset on error too
        // Maybe show a toast message
      }
    });

    // Remove the old setTimeout for URL update
    // setTimeout(() => { ... }, 0);
  }

  public toggleVerseTranslation(event: Event, verseNumber: number): void {
    event.preventDefault();
    const verseElement = (event.target as HTMLElement).closest('.verse-container');
    if (verseElement) {
      const translation = verseElement.querySelector('.translation');
      if (translation) {
        translation.classList.toggle('show');
      }
    }
  }

  public showWordTranslation(word: any, event: Event): void {
    event.stopPropagation();
    this.selectedWord = word;
  }

  // Page navigation methods
  public nextPage(): void { // Now goes to PREVIOUS page (lower number)
    // Check if not already at the first page
    if (this.currentPage > this.FIRST_PAGE) {
      this.currentPage--;
      this.displayPageNumberSubject.next(this.actualToDisplayPage(this.currentPage));
      // Load the new page content
      this.loadMushafPage(this.currentPage);
      // ++ ADD: Update URL after navigating page ++
      this.updateUrlParams();
      // ++ ADD: Save history for the new page ++
      this.debouncedSaveHistory({ type: 'page', page: this.currentPage, surah: this.currentSurah });
    } else {
      // //////console.log.log('[nextPage] Already at the first page.');
    }
  }

  public previousPage(): void { // Now goes to NEXT page (higher number)
    // Check if not already at the last page
    if (this.currentPage < this.LAST_PAGE) {
      this.currentPage++;
      this.displayPageNumberSubject.next(this.actualToDisplayPage(this.currentPage));
      // Load the new page content
      this.loadMushafPage(this.currentPage);
      // ++ ADD: Update URL after navigating page ++
      this.updateUrlParams();
      // ++ ADD: Save history for the new page ++
      this.debouncedSaveHistory({ type: 'page', page: this.currentPage, surah: this.currentSurah });
    } else {
      // //////console.log.log('[previousPage] Already at the last page.');
    }
  }

  public goToPage(): void {
    const targetDisplayPage = parseInt(this.pageInput.toString(), 10);

    // Validate the input 
    if (!isNaN(targetDisplayPage) && targetDisplayPage >= 1 && targetDisplayPage <= this.DISPLAY_TOTAL) {
      const targetActualPage = this.displayToActualPage(targetDisplayPage);

      // Check if already on the target page
      if (this.currentPage === targetActualPage) {
        // //////console.log.log('[goToPage] Already on target page.');
        return; // Do nothing if already there
      }

      this.currentPage = targetActualPage;
      this.displayPageNumberSubject.next(targetDisplayPage);

      // Load the new page content
      this.loadMushafPage(this.currentPage);
      // ++ ADD: Update URL after navigating page ++
      this.updateUrlParams();
      // ++ ADD: Save history for the new page ++
      // Need to get the surah for the target page to save history correctly
      const targetSurah = this.getSurahFromPage(this.currentPage) || this.currentSurah; // Fallback to currentSurah
      this.debouncedSaveHistory({ type: 'page', page: this.currentPage, surah: targetSurah });
    } else {
      this.toastService.showError('Invalid page number. Please enter a number between 1 and 604.');
    }
  }

  // View control methods
  public togglePageView(): void {
    // Prevent enabling double page view on mobile
    if (this.isMobile && !this.isDoublePageView) {
      this.toastService.showInfo("Double page view is not available on mobile devices.");
      return;
    }
    this.isDoublePageView = !this.isDoublePageView;
    // When switching back to single view, ensure the right page is loaded if needed
    if (!this.isDoublePageView) {
      this.loadMushafPage(this.currentPage, true); // Pass true when switching view
      this.changeDetector.markForCheck(); // <<< Add markForCheck here
    } else {
       // If switching TO double view, need to load potentially
       this.loadMushafPage(this.currentPage, true); // Pass true here too
       this.changeDetector.markForCheck(); // <<< Add markForCheck here too
    }
    // Save preference (optional)
    // this.debouncedSavePreferences(); 
  }

  public zoomMushaf(delta: number): void {
    this.mushafZoom = Math.min(Math.max(0.5, this.mushafZoom + delta), 2.0);
  }

  // Add the methods in their correct locations
  public selectSearchResult(result: any): void {
    if (result.type === 'surah') {
      this.selectSurah(result.number);
    } else {
      this.goToVerse(result.verse);
    }
  }

  public logTranslationChange(event: any): void {
    // // ////////console.log.log('Translation changed:', event);
  }

  public selectTranslation(translationId: string): void {
    // ////////console.log.log('[selectTranslation] Changing translation to:', translationId);
    this.selectedTranslation = translationId;
    // Reload current surah with new translation
    this.loadVerses(this.currentSurah);
    // Save preference
    // Fix 2.3: Pass preferences to debouncedSavePreferences
    this.debouncedSavePreferences({ selectedTranslation: translationId });
  }

  public playCurrentSurah(): void {
    if (this.isPlayingFullSurah) {
      if (this.audioPlayer) {
        this.audioPlayer.pause();
     this.audioPaused = true;
      }
     this.isPlayingFullSurah = false;
    } else {
      this.playFullSurah();
    }
  }

  loadVerses(surahNumber: number = this.currentSurah || 1): void {
    this.isAudioLoading = true;
    this.loadSurahSubscription?.unsubscribe();
    // +++ MODIFIED: Call quranService.getSurah and pass selectedTranslation +++
    this.loadSurahSubscription = this.quranService.getSurah(surahNumber, this.selectedTranslation, this.selectedReciter.id).pipe(
      // --- Keep existing pipe operators --- //
      tap(verses => {
        this.verses = verses; // Assign fetched verses
        this.currentSurahDetails = this.surahs.find(s => s.number === surahNumber);
        // this.currentSurah is already set in loadSurah

        
        // Cache logic (if needed, ensure it uses correct translationId)
        // this.setCachedVerses(surahNumber, this.selectedReciter.id, verses);

        this.isAudioLoading = false;
        this.changeDetector.markForCheck();
        
        // Update URL params (should be done after content loads)
        this.updateUrlParams();

        // Scroll to the correct verse after verses are loaded
        // Defer this slightly to ensure rendering happens
        setTimeout(() => {
            // Check if we came from history navigation that specified a verse
            const historyState = window.history.state;
            const targetVerse = historyState?.scrollToVerse || this.currentVerse;

            this.scrollToVerse(targetVerse);
            // Clear the history state flag after use
            if (historyState?.scrollToVerse) {
                 delete historyState.scrollToVerse;
                 window.history.replaceState({ ...historyState }, '', window.location.href);
            }

        }, 100); // Small delay

      }),
      catchError(err => {

        this.isAudioLoading = false;
        this.verses = []; // Clear verses on error
        this.toastService.showError('Failed to load surah data.');
        this.changeDetector.markForCheck();
        return of([]); // Return empty array on error to keep the stream alive
      })
    ).subscribe();
  }

  private loadCurrentSurah(): void {
    // Load the current surah data
    if (this.currentSurah) {
      // Implementation will depend on your Quran data service
      // This is just a placeholder
      // // ////////console.log.log('Loading surah:', this.currentSurah);
    }
  }

  private setupKeyboardNavigation(): void {
    // Setup keyboard navigation handlers
    document.addEventListener('keydown', (event: KeyboardEvent) => {
      // Ignore keyboard events if an input element is focused
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLSelectElement) {
        return;
      }
      if (this.isMushafView) {
        // Mushaf View: Arrow keys change page
        if (event.key === 'ArrowRight') {
          this.nextPage();
        } else if (event.key === 'ArrowLeft') {
          this.previousPage();
        }
      } else {
        // Translation View: Arrow keys change verse
        if (event.key === 'ArrowRight') {
          this.navigateToNextVerse();
        } else if (event.key === 'ArrowLeft') {
          this.navigateToPreviousVerse();
        }
      }
    });
  }

  private navigateToNextVerse(): void {
    // Implementation for next verse navigation
    // // ////////console.log.log('Navigate to next verse');
  }

  private navigateToPreviousVerse(): void {
    // Implementation for previous verse navigation
    // // ////////console.log.log('Navigate to previous verse');
  }

  // Add this method to validate reciter ID
  private validateReciterId(reciterId: number): number {
    if (this.reciters.some(r => r.id === reciterId)) {
      return reciterId;
    }
    return this.reciters[0]?.id || 1;
  }

  private loadReadingHistory(): Promise<void> {
    // Check if user is logged in
    if (!this.user) {
      // Try loading from localStorage if not logged in
      try {
        const prefs = JSON.parse(localStorage.getItem('quran_reader_preferences') || '{}');
        this.readingHistory = Array.isArray(prefs.readingHistory) ? prefs.readingHistory : [];
      } catch (e) {
        this.readingHistory = [];

      }
      return Promise.resolve();
    }
    // Fetch from service if logged in
    return firstValueFrom(this.authService.getReadingHistory()).then((response: ReadingHistoryResponse) => {
      if (response.success && Array.isArray(response.history)) {
        this.readingHistory = response.history;
        // ////////console.log.log('[QuranReader loadReadingHistory] Loaded history from server:', this.readingHistory);
      } else {

        // Optionally load from local storage as fallback even if logged in?
        try {
          const prefs = JSON.parse(localStorage.getItem('quran_reader_preferences') || '{}');
          this.readingHistory = Array.isArray(prefs.readingHistory) ? prefs.readingHistory : [];
        } catch (e) { 
          this.readingHistory = [];
        }
      }
    }).catch(error => {

      this.readingHistory = []; // Clear history on any error from the service
    });
  }

  // Add these methods for page number conversion
  private actualToDisplayPage(actualPage: number): number {
    // The display page (1-604) is the actual page (10-613) minus 9
    // However, ensure it doesn't go below 1
    return Math.max(1, actualPage - (this.FIRST_PAGE - 1)); 
  }

  private displayToActualPage(displayPage: number): number {
    // The actual page is the display page plus 9
    // Clamp the result between FIRST_PAGE and LAST_PAGE
    return Math.max(this.FIRST_PAGE, Math.min(this.LAST_PAGE, displayPage + (this.FIRST_PAGE - 1)));
  }

  private async loadMushafPage(actualPageNumber: number, isViewChange: boolean = false) {
    if (isNaN(actualPageNumber) || actualPageNumber < this.FIRST_PAGE || actualPageNumber > this.LAST_PAGE) {

        actualPageNumber = this.FIRST_PAGE;
        this.displayPageNumberSubject.next(this.actualToDisplayPage(actualPageNumber));
        this.currentPage = actualPageNumber;
    }
    this.isLoading = true;
    this.changeDetector.markForCheck();

    try {
        const pageData = await firstValueFrom(this.quranFlash.getMushafPage(actualPageNumber));
        this.mushafPage = pageData;
        // +++ ADD LOG BEFORE SETTING URL +++

        this.pageImageUrl = pageData.imageUrl;
        // +++ ADD LOG AFTER SETTING URL +++

        // +++ FORCE CHANGE DETECTION +++
        this.changeDetector.markForCheck();

        if (this.isDoublePageView) {
            const nextPageNumber = actualPageNumber + 1;
            if (nextPageNumber <= this.LAST_PAGE) {
                const nextPageData = await firstValueFrom(this.quranFlash.getMushafPage(nextPageNumber));
                this.secondPageImageUrl = nextPageData.imageUrl;
            } else {
                this.secondPageImageUrl = '';
            }
        } else {
            this.secondPageImageUrl = '';
        }

        this.currentPage = actualPageNumber;
        this.displayPageNumberSubject.next(this.actualToDisplayPage(actualPageNumber));
        this.pageInput = this.actualToDisplayPage(actualPageNumber);
        this.updateCurrentSurah(actualPageNumber);

        if (!isViewChange) {
           this.debouncedSaveHistory({ type: 'page', page: actualPageNumber, surah: this.currentSurah });
        }
    } catch (error) {

        this.pageImageUrl = 'assets/images/image-load-error.png';
        this.secondPageImageUrl = '';
    } finally {
        this.isLoading = false;
        this.changeDetector.markForCheck();
    }
  }

  private preloadImage(url: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve();
      img.onerror = (errorEvent) => {
          // More detailed error logging
          // //console.log.error(`Failed to load image. URL: ${url}. Error:`, errorEvent);
          reject(new Error(`Failed to load image: ${url}`));
      };
      img.src = url;
    });
  }

 private removeAudioEvents(): void {
    if (this.audioPlayer) {
      // Use the bound references if they exist, otherwise use inline functions
      this.audioPlayer.removeEventListener('timeupdate', this.onTimeUpdate);
      this.audioPlayer.removeEventListener('loadedmetadata', this.onLoadedMetadata);
      this.audioPlayer.removeEventListener('ended', this.onEnded);
      this.audioPlayer.removeEventListener('error', this.onError);
      this.audioPlayer.removeEventListener('pause', this.onPause);
      this.audioPlayer.removeEventListener('play', this.onPlay);
      this.audioPlayer.removeEventListener('waiting', this.onAudioWaiting);
      this.audioPlayer.removeEventListener('playing', this.onAudioPlaying);
      this.audioPlayer.removeEventListener('canplay', this.onAudioPlaying);
      // Need a way to remove the anonymous functions for loading states if added directly
      // If storing references isn't feasible, this part might not fully remove them
      // //console.log.warn('Cannot guarantee removal of anonymous loading event listeners');
    }
  }

  // Renamed from attemptPlayback for clarity
  private startPlaybackWhenReady(): void {
    if (this.audioPlayer && !this.isPlaying && this.isAudioLoading) { // Only play if loading and not already playing
        // // ////////console.log.log('Attempting to play audio now that it is ready...');
        this.audioPlayer.play()
            .then(() => {
                // // ////////console.log.log('Audio play() promise resolved after ready.');
                // isPlaying and isAudioLoading state will be updated by 'play' and 'canplay' event handlers
            })
            .catch(err => {
                // //console.log.error('Error starting playback after ready:', err);
                this.handleAudioError('Could not start audio playback.');
            });
    }
  }

  // --- Event Handlers ---

  private updateRecitingVerse(currentTime: number): void {
    if (!this.isPlayingFullSurah || !this.verseTimings || this.verseTimings.length === 0) {
      this.currentRecitingVerse = null; // Clear if not playing full surah or no timings
      return;
    }

    // Find the verse whose time range includes the current time
    // Add a small buffer (e.g., 0.2 seconds) to the end time for smoother transitions
    const buffer = 0.2;
    const currentVerseTiming = this.verseTimings.find(timing => 
      currentTime >= timing.timestamp_from && currentTime < (timing.timestamp_to + buffer)
    );

    const newRecitingVerse = currentVerseTiming ? currentVerseTiming.verse_number : null;

    if (this.currentRecitingVerse !== newRecitingVerse) {
      this.currentRecitingVerse = newRecitingVerse;
      // // ////////console.log.log(`Highlighting verse: ${this.currentRecitingVerse}`); // Optional log
      // Maybe scroll to this verse if needed?
      // if(this.currentRecitingVerse) this.scrollToVerse(this.currentRecitingVerse);
      this.changeDetector.markForCheck(); // Update view for highlighting
    }
  }

  private loadVerseTimings(surahNumber: number): void {
    this.quranService.getChapterAudio(surahNumber, this.selectedReciter?.id ?? 1).subscribe({
      next: (audio: ChapterAudio | null) => {
        this.verseTimings = audio?.timings ?? [];
        this.changeDetector.markForCheck();
      },
      error: () => {
        this.verseTimings = [];
        this.changeDetector.markForCheck();
      }
    });
  }

  // --- End Event Handlers ---

  // Add this function back
  trackVerse(index: number, verse: QuranVerse): number {
    return verse.number; // Track by verse number
  }

  goToHistoryEntry(entry: ReadingHistory): void {
    // ////////console.log.log('Navigating to history entry:', entry);
    this.ngZone.run(() => {
      if (entry.type === 'verse' && entry.surah && entry.verse) {
        // Navigate to Translation View
        this.router.navigate(['/quran'], {
          queryParams: {
            surah: entry.surah,
            verse: entry.verse,
            mode: 'translation' // Explicitly set mode
          },
          queryParamsHandling: 'merge' // Merge to keep other params like reciter?
        }).then(success => {
          if (success) {
            // ////////console.log.log('Navigation successful to verse:', entry.surah, entry.verse);
            // Force re-render or data load if needed after navigation
            this.changeDetector.markForCheck();
          } else {

          }
        });
      } else if (entry.type === 'page' && entry.page) {
        // Navigate to Mushaf View
        const displayPage = this.actualToDisplayPage(entry.page);
        this.router.navigate(['/quran'], {
          queryParams: {
            page: displayPage, // Navigate using display page number
            mode: 'mushaf' // Explicitly set mode
          },
           queryParamsHandling: 'merge'
        }).then(success => {
          if (success) {
            // ////////console.log.log('Navigation successful to page:', displayPage);
            this.changeDetector.markForCheck();
          } else {

          }
        });
      } else {

        this.toastService.showError('Cannot navigate to this history entry.');
      }
    });
  }

  // +++ ADD Scroll Listener +++
  @HostListener('window:scroll')
  onWindowScroll(): void {
    this.dismissWordPopover();

    const currentScrollPosition = window.pageYOffset || document.documentElement.scrollTop;
    const scrollDifference = currentScrollPosition - this.lastScrollPosition;

    // Use the existing scrollThreshold property
    if (Math.abs(scrollDifference) >= this.scrollThreshold) { 
      if (currentScrollPosition > this.lastScrollPosition && currentScrollPosition > 100) {
        // Scrolling Down & past a certain point
        
        // Mobile: Hide header
        if (this.isMobile && !this.isMobileHeaderHidden) {
          this.isMobileHeaderHidden = true;
          this.cdr.markForCheck(); 
        }
        
        // Desktop/All: Minimize main controls when scrolling down
        if (!this.isMainControlsMinimized && !this.isMushafView) {
          this.isMainControlsMinimized = true;
          this.isPopupOpen = false;
          this.cdr.markForCheck();
        }
      } else {
        // Scrolling Up or near the top
        
        // Mobile: Show header
        if (this.isMobile && this.isMobileHeaderHidden) {
          this.isMobileHeaderHidden = false;
          this.cdr.markForCheck(); 
        }
        
        // Keep the hover dock as the control surface; don't expand the
        // inline settings panel again just because we scrolled to the top.
        if (currentScrollPosition < 50 && this.isMainControlsMinimized && !this.isMobile) {
          this.isMainControlsMinimized = false;
          this.cdr.markForCheck();
        }
      }
      this.lastScrollPosition = currentScrollPosition <= 0 ? 0 : currentScrollPosition; // For Mobile or negative scrolling
    }
  }

  // +++ NEW Method to Detect and Update Verse on Scroll +++
  private detectAndUpdateCurrentVerse(): void {
    if (this.isMushafView || this.isAudioLoading || !this.verses?.length) {
      return; // Don't detect verse if in mushaf view, loading, or no verses
    }

    // ++ Adjusted Offset: Trigger slightly *before* the top aligns with header bottom ++ 
    const viewportTopOffset = 500; // Adjust this offset. Should be slightly LESS than the header height
    let candidateVerseElement: HTMLElement | null = null;
    let bestCandidateTop = -Infinity; // Initialize to find the highest element below the offset

    // Iterate through verse elements to find the one whose top is closest to, but below or at, the offset
    const verseElements = document.querySelectorAll('.verse-card');
    verseElements.forEach(element => {
        const rect = element.getBoundingClientRect();
        // Check if the top of the element is at or below the offset
        if (rect.top <= viewportTopOffset) {
             // We want the element whose top is highest (closest to the offset from below)
            if (rect.top > bestCandidateTop) {
                bestCandidateTop = rect.top;
                candidateVerseElement = element as HTMLElement;
            }
        }
    });

    // If no element's top is at or below the offset, default to the first verse
    if (!candidateVerseElement && verseElements.length > 0) {
         candidateVerseElement = verseElements[0] as HTMLElement;
    }

    if (candidateVerseElement) {
      const verseId = candidateVerseElement.id;
      const verseNumberMatch = verseId.match(/verse-(\d+)/);
      if (verseNumberMatch && verseNumberMatch[1]) {
        const detectedVerseNumber = parseInt(verseNumberMatch[1], 10);

        // Update currentVerse and URL only if it has changed significantly
        if (this.currentVerse !== detectedVerseNumber) {
           // // ////////console.log.log(`[Scroll Listener] Detected verse change: ${this.currentVerse} -> ${detectedVerseNumber}`);
           this.ngZone.run(() => { // Run updates within NgZone
               this.currentVerse = detectedVerseNumber;
               this.updateUrlParams(true); // Update URL, REPLACE entry for scroll updates
               // No need for markForCheck here usually, as updateUrlParams -> router handles it
           });
        }
      }
    }
  }

  // ++ NEW Method for Audio Player Toggle ++
  public toggleAudioPlayerView(): void {
    this.isAudioPlayerMinimized = !this.isAudioPlayerMinimized;
  }

  // ++ NEW Method to handle tapping on the Mushaf view (show controls) ++
  public toggleMushafControls(): void {
    this.isControlsMinimized = !this.isControlsMinimized;
  }

  // Need to add this helper function if it doesn't exist
  private getSurahFromPage(actualPage: number): number | null {
      let foundSurah: number | null = null;
      let latestStartPage = -1;
  
      // Use the mapping from QuranFlashService
      Object.entries(this.quranFlash.surahPageMap).forEach(([surahStr, startPage]) => {
        const surahNum = parseInt(surahStr);
        // Compare actual pages
        if (startPage <= actualPage && startPage > latestStartPage) {
          foundSurah = surahNum;
          latestStartPage = startPage;
        }
      });
      return foundSurah;
  }

  // --- NEW loadUserPreferences (with initialLoad flag) ---
  private async loadUserPreferences(initialLoad: boolean = false): Promise<any> { // Return prefs
    // ////////console.log.log(`[loadUserPreferences] Called. initialLoad flag: ${initialLoad}`);
     try {
         // Initialize reciters first (redundant if called after loadRecitersData, but safe)
         if (!this.reciters || this.reciters.length === 0) {
              await this.loadRecitersData();
         }
         if (!this.reciters?.length) {

             return {}; // Return empty object
         }

         let prefs: any = {}; // Initialize empty prefs

         // Try local storage first
         const localPrefs = localStorage.getItem('quran_reader_preferences');
         if (localPrefs) {
             try {
                 prefs = JSON.parse(localPrefs);
                 // If the local saved translation is the old default (131), change it to the new default (20)
                 if (prefs.selectedTranslation === '131') {

                     prefs.selectedTranslation = '20';
                 }
             } catch (error) {

                 prefs = {}; // Reset on parse error
             }
         }

         // Try loading from server if user is authenticated
         const isLoggedIn = await this.authService.isAuthenticated();
         if (isLoggedIn) {
             try {
                 const serverPrefs = await this.authService.getUserPreferences();
                 if (serverPrefs) {
                     // Merge server prefs over local prefs (server is source of truth)
                     prefs = { ...prefs, ...serverPrefs };
                     // If the merged server/local translation is the old default (131), change it to the new default (20)
                     if (prefs.selectedTranslation === '131') {

                         prefs.selectedTranslation = '20';
                     }
                     // ////////console.log.log('[loadUserPreferences] Loaded preferences from server.');
                 }
             } catch (error) {

                 // Keep local prefs if server fails
             }
         }
                 // *** Assign the loaded/merged preferences to the component property ***
        this.preferences = prefs;

         // --- Log Loaded State ---
         if (prefs.lastState) {

         } else {

         }

         // --- Apply Preferences ---
         // ////////console.log.log('[loadUserPreferences] Applying preferences:', prefs);

         // Apply Secondary Preferences (Reciter, Translation, FontSize, Tajweed)
        // These act as defaults *if* not overridden by URL params later
        if (prefs.selectedReciter) {
            const reciterId = parseInt(prefs.selectedReciter, 10);
            const foundReciter = this.reciters.find(r => r.id === reciterId);
            if (foundReciter) {
                this.selectedReciter = foundReciter;
                // ////////console.log.log(`[loadUserPreferences] Applied reciter pref: ${foundReciter.name}`);
            }
        }
        if (prefs.selectedTranslation) {
            this.selectedTranslation = prefs.selectedTranslation;
            // ////////console.log.log(`[loadUserPreferences] Applied translation pref: ${this.selectedTranslation}`);
        }
        if (prefs.fontSize) {
            this.fontSize = prefs.fontSize;
            // ////////console.log.log(`[loadUserPreferences] Applied font size pref: ${this.fontSize}`);
        }
        // Light mode defaults on; dark mode defaults off and is stored separately
        this.applyTajweedPreference(prefs);

         // Apply isMainControlsMinimized state (default to false if not set)
         if (prefs.lastState && typeof prefs.lastState.isMainControlsMinimized === 'boolean') {
             this.isMainControlsMinimized = prefs.lastState.isMainControlsMinimized;
         } else {
             // When no preferences exist (e.g., after cache clear), default to expanded controls
             this.isMainControlsMinimized = false;
         }
         
         // Force change detection to ensure controls render
         this.cdr.markForCheck();

         // Don't Apply Primary State during initial load, ngOnInit handles it
         if (initialLoad) {
             // ////////console.log.log('[loadUserPreferences] Skipping application of primary lastState during initial load.');
         }

         // Load last state values into component properties for later use (e.g., toggleView)
         if (prefs.lastState) {
            this.lastTranslationSurah = prefs.lastState.lastTranslationSurah || 1;
            this.lastTranslationVerse = prefs.lastState.lastTranslationVerse || 1;
            this.lastMushafPage = prefs.lastState.lastMushafPage || this.FIRST_PAGE; // Load actual page
            // Apply secondary state like controls minimized here.
            if (typeof prefs.lastState.isMainControlsMinimized === 'boolean') {
                 this.isMainControlsMinimized = prefs.lastState.isMainControlsMinimized;
                 // ////////console.log.log(`[loadUserPreferences] Applied isMainControlsMinimized pref: ${this.isMainControlsMinimized}`);
            }
         }

         // Don't save merged preferences here, let savePreferences be called explicitly when needed.
         return prefs; // Return the loaded/merged prefs

     } catch (error) {

         return {}; // Return empty object on error
     }
  }
  // --- END NEW loadUserPreferences ---

  // --- Simplified subscribeToRouteParams (removing flag checks) ---
  private subscribeToRouteParams(): void {

    if (this.routeParamsSub) {
      this.routeParamsSub.unsubscribe(); // Unsubscribe from previous if any
    }

    this.routeParamsSub = this.route.queryParams.pipe(
      takeUntil(this.destroy$) // Auto-unsubscribe on destroy
      // distinctUntilChanged(), // Consider adding if needed, but check performance
    ).subscribe(async (params) => {

      // --- Prevent Overwrite on Default Navigation Back ---
      // If initial load is done and URL params are effectively empty/default, don't proceed.
      // This prevents resetting state set by ngOnInit based on saved preferences.
      const routePage = params['page'] ? parseInt(params['page'], 10) : null;
      const routeMode = params['mode'];
      const routeSurah = params['surah'] ? parseInt(params['surah'], 10) : null;
      const routeVerse = params['verse'] ? parseInt(params['verse'], 10) : null;
      const routeReciterId = params['reciter'] ? parseInt(params['reciter'], 10) : null;
      const routeTranslation = params['translation'];

      if (this.initialLoadComplete && !routeSurah && !routeVerse && !routePage && !routeMode) {

        return; // Exit early, keep state set by ngOnInit
      }

      // --- Proceed with URL parameter processing ---

      // Check 1: Exit early if initial load isn't done OR we are intentionally ignoring this change
      if (!this.initialLoadComplete || this.ignoreNextQueryParamChange) {
          if (this.ignoreNextQueryParamChange) {
              this.ignoreNextQueryParamChange = false; // Reset ignore flag after use

          } else {

          }
          return;
      }

      // Check 2: Exit early if URL params are effectively empty/default
      if (!routeSurah && !routeVerse && !routePage && !routeMode) {

          return; // Exit early, keep state set by ngOnInit
      }

      // Check 3: Exit early if URL params are the same as current state
      if (this.isMushafView === (routeMode === 'mushaf') && 
          this.currentSurah === routeSurah && 
          this.currentVerse === routeVerse && 
          this.currentPage === routePage) { // Note: currentPage is actual page, routePage is display page. Revisit comparison if needed.

          return; // Exit early, no changes needed
      }

      // --- If state differs, update component from URL ---

      let needsContentLoad = false; // Flag to reload content
      let needsSecondaryUpdate = false; // Flag for secondary changes

      // Update Primary State (View Mode, Surah, Verse/Page)
      // Compare primary navigation state
      const urlIsMushaf = routeMode === 'mushaf';
      const urlTargetDisplayPage = urlIsMushaf ? (routePage || 1) : (this.actualToDisplayPage(this.quranFlash.surahPageMap[routeSurah || 1] || this.FIRST_PAGE));
      const urlTargetActualPage = this.displayToActualPage(urlTargetDisplayPage);

      // Determine if primary state needs update
      const primaryStateDiffers = 
          this.isMushafView !== urlIsMushaf ||
          this.currentSurah !== (routeSurah || 1) || 
          (!urlIsMushaf && this.currentVerse !== (routeVerse || 1)) ||
          (urlIsMushaf && this.displayPageNumberSubject.value !== urlTargetDisplayPage);

      if (primaryStateDiffers) {

          this.isMushafView = urlIsMushaf;
          this.currentSurah = routeSurah || 1;
          this.selectedSurah = routeSurah || 1; // Keep dropdown synced
          this.currentVerse = routeVerse || 1;
          this.displayPageNumberSubject.next(urlTargetDisplayPage); // Sync display page
          this.pageInput = urlTargetDisplayPage; // Sync input field
          this.currentPage = urlTargetActualPage; // Update internal actual page
          this.updateTitleAndMeta(this.currentSurah); // Update title/meta
          needsContentLoad = true; // Primary navigation changed, need to reload
      }

      // Update Secondary State (Reciter/Translation)
      if (routeReciterId !== null && routeReciterId !== undefined && routeReciterId !== this.selectedReciter?.id) {
          const foundReciter = this.reciters.find(r => r.id === routeReciterId);
          if (foundReciter) {
              this.selectedReciter = foundReciter;
              needsSecondaryUpdate = true;

          }
      }
      if (routeTranslation !== null && routeTranslation !== undefined && routeTranslation !== this.selectedTranslation) {
          this.selectedTranslation = routeTranslation;

          needsSecondaryUpdate = true;
          needsContentLoad = true; // Translation change ALWAYS requires content reload
      }

      // Trigger Change Detection if any state updated
      if (primaryStateDiffers || needsSecondaryUpdate) { // Use the calculated flag
           this.changeDetector.markForCheck();
      }

      // Reload Content if Needed
      if (needsContentLoad) {

          // Use the updated state derived from the URL
          // Pass the calculated target state variables
          this.loadInitialContent(this.currentSurah, this.currentVerse, this.isMushafView, this.displayPageNumberSubject.value);
      } else if (needsSecondaryUpdate) {
          // Only secondary changed, save preferences now
            this.debouncedSavePreferences({ lastState: { isMainControlsMinimized: this.isMainControlsMinimized } });
      }
    });
  }

  // --- Add method to close Tafsir display ---

  // ---

  
getSurahName(surahNumber: string | number): string {
  const num = typeof surahNumber === 'string' ? parseInt(surahNumber, 10) : surahNumber;
  const surah = this.surahs.find(s => s.number === num);
  return surah ? surah.englishName : `Surah ${num}`;
}

  public handleBubbleClick(): void {
    // ONLY change the audio player minimized state
    this.isAudioPlayerMinimized = false; 
    // REMOVE: this.isPopupOpen = true; 
    this.changeDetector.markForCheck();
  }

  // Drag end handler - Make sure it doesn't expand
  onBubbleDragEnd(event: any): void { // Use any for now, replace with CdkDragEnd if imported
    // ////////console.log.log('Bubble drag ended', event);
    this.isDraggingBubble = false; // <<< RESET THIS LINE
    // You might save the bubble position here if you wanted it to persist
    // For now, ensure preferences like controls minimized state are saved.
    // Fix 2: Pass preferences to debouncedSavePreferences in onBubbleDragEnd
    this.debouncedSavePreferences({ lastState: { isMainControlsMinimized: this.isMainControlsMinimized } });
  }

  // Simple debounce function
  private debounce<T extends (...args: any[]) => any>(func: T, delay: number): (...args: Parameters<T>) => void {
    let timeoutId: any;
    return function(this: any, ...args: Parameters<T>) {
      clearTimeout(timeoutId);
      timeoutId = setTimeout(() => {
        func.apply(this, args);
      }, delay);
    };
  }

  async saveQuranReaderState(state: any): Promise<void> {
    // Fix: Use authService to get the current user
    const user = this.authService.getCurrentUser();
    if (!user) {
      return Promise.reject(new Error('No user logged in'));
    }

    try {
      // Validate state before saving
      if (!state || !state.surah || !state.verse ||
          typeof state.surah !== 'number' || typeof state.verse !== 'number' ||
          state.surah < 1 || state.surah > 114 || state.verse < 1) {
        // //////console.log.warn('Invalid state provided to saveQuranReaderState:', state);
      return;
    }

      // --- REMOVED: Redundant history saving logic ---
      // The history saving is handled by debouncedSaveHistory triggered by scroll/navigation.
      // Removing the conflicting logic here.

    } catch (error) {
      // //////console.log.error('Error saving Quran reader state:', error);
      throw error;
    }
  }

  onVerseFinished(ayahKey: string) {
    if (!this.assignmentId) return;
    this.progressService.incrementAttempt(this.assignmentId, ayahKey);
  }
  
  submitAssignment() {
    if (!this.assignmentId) return;
    // Implementation for creating a submission document
    console.log('Submitting assignment:', this.assignmentId);
    // You'd call a service here to create the submission
  }

  // Placeholder implementations
  highlightRange(startAyah: number, endAyah: number) {
    console.log(`Highlighting verses from ${startAyah} to ${endAyah}`);
    // Future implementation: Add a CSS class to the verse elements in this range.
  }

  /**
   * Queue verse-by-verse audio for a specific ayah range (DON'T auto-play)
   */
  private queueAyahRangeAudio(surah: number, startAyah: number, endAyah: number): void {
    // Just prepare the playlist, don't auto-play
    this.assignmentAudioPlaylist = [];
    for (let ayah = startAyah; ayah <= endAyah; ayah++) {
      this.assignmentAudioPlaylist.push(ayah);
    }
  }

  /**
   * Play all assignment ayahs with auto-scroll
   */
  public playAllAssignmentAyahs(): void {
    if (this.assignmentAudioPlaylist.length === 0) return;
    
    // Scroll to the FIRST verse of the assignment at the TOP
    const firstVerse = this.assignmentAudioPlaylist[0];
    setTimeout(() => {
      this.scrollToVerse(firstVerse);
    }, 100);
    
    // Minimize the homework bar to show compact player
    this.homeworkBar.minimized = true;
    this.isPlayingAssignmentAudio = true;
    this.wantsPlayback = true;
    this.intentionalPause = false;
    this.configureAudioSessionType();
    this.changeDetector.markForCheck();
    
    this.playVerseSequence(this.currentSurah, this.assignmentAudioPlaylist, 0, true);
  }

  /**
   * Pause assignment audio playback
   */
  public pauseAssignmentAudio(): void {
    if (this.audioPlayer) {
      this.markUserPaused();
      this.audioPlayer.pause();
    }
    this.audioPaused = true;
    this.changeDetector.markForCheck();
  }

  /**
   * Resume assignment audio playback
   */
  public resumeAssignmentAudio(): void {
    if (this.audioPlayer) {
      this.markUserPlaying();
      this.audioPlayer.play().catch(() => this.scheduleResume(this.audioPlayer));
    }
    this.audioPaused = false;
    this.changeDetector.markForCheck();
  }

  /**
   * Stop assignment audio playback
   */
  public stopAssignmentAudio(): void {
    this.wantsPlayback = false;
    this.intentionalPause = true;
    this.cancelResumeLoop();
    this.releaseAudioFocus();
    this.isPlayingAssignmentAudio = false;
    
    // Expand the homework bar back to full view
    this.homeworkBar.minimized = false;
    
    // Stop the audio player
    if (this.audioPlayer) {
      this.audioPlayer.pause();
      this.audioPlayer.currentTime = 0;
    }
    
    // Reset playback state
    this.isPlaying = false;
    this.audioPaused = true;
    this.currentPlayingVerse = null;
    
    // Remove currently playing highlight
    document.querySelectorAll('.currently-playing-verse').forEach(el => {
      el.classList.remove('currently-playing-verse');
    });
    
    this.changeDetector.markForCheck();
  }

  /**
   * Toggle play/pause for assignment audio
   */
  public togglePlayPause(): void {
    if (!this.audioPlayer) {
      return;
    }

    if (this.audioPaused) {
      this.markUserPlaying();
      this.audioPlayer.play().catch((error) => {
        console.error('Error resuming audio:', error);
        this.toastService.showError('Failed to resume audio playback');
      });
      this.audioPaused = false;
    } else {
      this.markUserPaused();
      this.audioPlayer.pause();
      this.audioPaused = true;
    }

    this.changeDetector.markForCheck();
  }

  // ============================================================================
  // READER PLAYBACK METHODS (Ayah-by-Ayah with Auto-Scroll)
  // ============================================================================

  /**
   * Open playback options dialog
   */
  public openPlaybackOptions(): void {
    this.showPlaybackOptions = true;
    this.showHistoryInDialog = false;
    this.expandedSequenceId = null;
    this.listeningHistory = this.listeningHistoryService.list();
    this.detectCurrentVerse();
    const last = this.verses.length || 1;
    this.customRangeStart = Math.min(this.currentVerse || 1, last);
    this.customRangeEnd = last;
    this.singleVerse = Math.min(this.currentVerse || 1, last);
    this.changeDetector.markForCheck();
  }

  /**
   * Close playback options dialog
   */
  public closePlaybackOptions(): void {
    this.showPlaybackOptions = false;
    this.changeDetector.markForCheck();
  }

  /**
   * Detect current verse in viewport or last clicked
   */
  private detectCurrentVerse(): void {
    // Priority 1: Last clicked verse
    if (this.lastClickedVerse && this.lastClickedVerse >= 1 && this.lastClickedVerse <= this.verses.length) {
      this.currentVerse = this.lastClickedVerse;
      return;
    }
    
    // Priority 2: First visible verse in viewport
    const visibleVerse = this.findFirstVisibleVerse();
    if (visibleVerse) {
      this.currentVerse = visibleVerse;
      return;
    }
    
    // Priority 3: Default to verse 1
    this.currentVerse = 1;
  }

  /**
   * Find first visible verse in viewport
   */
  private findFirstVisibleVerse(): number | null {
    const verses = Array.from(document.querySelectorAll('[id^="verse-"]'));
    for (const verseEl of verses) {
      const rect = verseEl.getBoundingClientRect();
      if (rect.top >= 0 && rect.top <= window.innerHeight / 2) {
        const verseId = (verseEl as HTMLElement).id.replace('verse-', '');
        return parseInt(verseId);
      }
    }
    return null;
  }

  /** Opens the dialog filled in from a saved sequence, e.g. when arriving from the profile page. */
  private openPlaybackFromHistory(sequenceId: string): void {
    const sequence = this.listeningHistoryService.find(sequenceId);
    this.ignoreNextQueryParamChange = true;
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { listen: null },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
    if (!sequence) return;
    this.showPlaybackOptions = true;
    this.listeningHistory = this.listeningHistoryService.list();
    this.fillDialogFromSequence(sequence);
    this.changeDetector.markForCheck();
  }

  private fillDialogFromSequence(sequence: ListeningSequence): void {
    const reciter = this.reciters.find(item => item.id === sequence.reciterId);
    if (reciter) this.selectedReciter = reciter;
    this.listenMode = sequence.mode;
    if (sequence.hours) this.listenHoursDraft = sequence.hours;
    if (sequence.repeatCount) this.repeatCountDraft = sequence.repeatCount;
    const lastVerse = this.surahs.find(s => s.number === sequence.surah)?.numberOfAyahs || this.verses.length;
    if (sequence.kind === 'surah') {
      this.playScope = 'surah';
      this.followAlong = false;
    } else if (sequence.kind === 'verse') {
      this.playScope = 'verse';
      this.singleVerse = sequence.startVerse || 1;
    } else if (sequence.startVerse === 1 && lastVerse && sequence.endVerse === lastVerse) {
      this.playScope = 'surah';
      this.followAlong = true;
    } else {
      this.playScope = 'range';
      this.customRangeStart = sequence.startVerse || 1;
      this.customRangeEnd = sequence.endVerse || lastVerse || 1;
    }
  }

  dismissResume(): void {
    this.pendingResume = null;
    this.listeningHistoryService.clearResumePoint();
    this.changeDetector.markForCheck();
  }

  async applyResume(): Promise<void> {
    const point = this.pendingResume;
    this.pendingResume = null;
    if (!point) return;
    this.closePlaybackOptions();
    const seq = point.sequence;

    const reciter = this.reciters.find(item => item.id === seq.reciterId);
    if (reciter) this.selectedReciter = reciter;

    if (seq.hours) this.listenHoursDraft = seq.hours;
    if (seq.repeatCount) this.repeatCountDraft = seq.repeatCount;
    this.applyListenMode(seq.mode);

    // Restore count progress — must happen AFTER applyListenMode (which zeroes it)
    // and must survive armListeningSession, so we use preserveRepeatProgress.
    if (seq.mode === 'count' && this.repeatTarget && point.passesDone > 0 && point.passesDone < this.repeatTarget) {
      this.repeatPassesDone = point.passesDone;
      this.preserveRepeatProgress = true;
    }

    if (seq.mode === 'hours' && point.remainingMs != null) {
      // Even with nothing left, finish the ayah or surah that was cut off.
      this.listenHours = Math.max(point.remainingMs, 60 * 1000) / (60 * 60 * 1000);
    }

    if (this.currentSurah !== seq.surah || !this.verses?.length) {
      try { await firstValueFrom(this.loadSurah(seq.surah)); } catch {
        this.preserveRepeatProgress = false;
        this.pendingResume = point;
        this.toastService.showError('Could not load the surah. Try again.');
        this.changeDetector.markForCheck();
        return;
      }
    }

    // Stop anything still loaded first; stopping after pendingContinue is set would cancel it.
    if (this.isPlayingReaderAudio) this.stopReaderAudio();
    this.pendingContinue = point;
    this.pendingSeekSec = point.positionSec > 1 ? point.positionSec : null;
    const last = this.verses.length;

    if (seq.kind === 'surah') {
      this.playFullSurah();
    } else if (seq.kind === 'verse') {
      const verse = this.verses.find(item => Number(item.number) === Number(seq.startVerse));
      if (!verse) {
        this.pendingContinue = null;
        this.pendingSeekSec = null;
        return;
      }
      await this.playVerseAudio(verse);
    } else {
      const start = Math.min(Math.max(seq.startVerse || 1, 1), last);
      const end = Math.min(Math.max(seq.endVerse || last, start), last);
      const from = point.verse != null && point.verse >= start && point.verse <= end ? point.verse : start;
      this.playReaderVerseRange(start, end, from);
    }

    this.changeDetector.markForCheck();
  }

  /** Short description of where a saved session stopped, e.g. "Ayah 12 · pass 2 of 6". */
  get resumeSummary(): string {
    const point = this.pendingResume;
    if (!point) return '';
    const seq = point.sequence;
    const parts: string[] = [];
    if (seq.kind === 'verse') parts.push(`Ayah ${seq.startVerse}`);
    else if (point.verse) parts.push(`Ayah ${point.verse}`);
    else if (point.positionSec > 1) parts.push(`At ${this.formatTime(point.positionSec)}`);
    else parts.push('From the start');
    if (seq.mode === 'count' && seq.repeatCount) parts.push(`pass ${Math.min(point.passesDone + 1, seq.repeatCount)} of ${seq.repeatCount}`);
    if (seq.mode === 'hours' && point.remainingMs != null) parts.push(this.formatRemaining(point.remainingMs));
    return parts.join(' · ');
  }

  chooseReciter(reciterId: number): void {
    const reciter = this.reciters.find(item => item.id === Number(reciterId));
    if (!reciter || reciter.id === this.selectedReciter?.id) return;
    this.selectedReciter = reciter;
    this.savePreferences();
    this.updateUrlParams(true);
    this.changeDetector.markForCheck();
  }

  stepRepeatCount(delta: number): void {
    this.repeatCountDraft = this.clampRepeatCount(this.repeatCountDraft + delta);
  }

  stepListenHours(delta: number): void {
    this.listenHoursDraft = this.clampHours(this.listenHoursDraft + delta);
  }

  hoursLabel(hours: number): string {
    return ListeningHistoryService.formatHours(hours);
  }

  get dialogSummary(): string {
    let what: string;
    if (this.playScope === 'surah') what = 'Whole surah';
    else if (this.playScope === 'verse') what = `Ayah ${this.singleVerse}`;
    else {
      const [a, b] = this.orderedRange();
      what = a === b ? `Ayah ${a}` : `Ayahs ${a}–${b}`;
    }
    switch (this.listenMode) {
      case 'count': return `${what} · ${this.repeatCountDraft} times`;
      case 'hours': return `${what} · for ${this.hoursLabel(this.listenHoursDraft)}`;
      case 'nonstop': return `${what} · until you stop`;
      default: return `${what} · once`;
    }
  }

  startFromDialog(): void {
    if (this.verses.length === 0) {
      this.toastService.showError('Verses are still loading. Try again in a moment.');
      return;
    }
    this.applyListenMode(this.listenMode);
    this.closePlaybackOptions();
    if (this.playScope === 'surah') {
      if (this.followAlong) this.playReaderVerseRange(1, this.verses.length);
      else this.playFullSurah();
      return;
    }
    if (this.playScope === 'verse') {
      const verse = this.verses.find(item => Number(item.number) === Number(this.singleVerse));
      if (verse) this.playVerseAudio(verse);
      return;
    }
    const [start, end] = this.orderedRange();
    this.playReaderVerseRange(start, end);
  }

  private orderedRange(): [number, number] {
    const last = Math.max(1, this.verses.length);
    const a = Math.min(Math.max(Number(this.customRangeStart) || 1, 1), last);
    const b = Math.min(Math.max(Number(this.customRangeEnd) || last, 1), last);
    return a <= b ? [a, b] : [b, a];
  }

  private applyListenMode(mode: ListeningMode): void {
    this.listenMode = mode;
    this.listenHours = mode === 'hours' ? this.clampHours(this.listenHoursDraft) : null;
    this.repeatTarget = mode === 'count' ? this.clampRepeatCount(this.repeatCountDraft) : null;
    this.repeatPassesDone = 0;
    const loop = mode === 'hours' || mode === 'nonstop';
    this.isRepeatEnabled = loop;
    this.isReaderLoopEnabled = loop;
  }

  clampRepeatCount(value: number): number {
    return Math.min(999, Math.max(1, Math.round(Number(value) || 1)));
  }

  private clampHours(value: number): number {
    const quarterHours = Math.round((Number(value) || 0.25) * 4) / 4;
    return Math.min(24, Math.max(0.25, quarterHours));
  }

  private currentListenMode(): ListeningMode {
    if (this.listenHours != null && this.listenHours > 0) return 'hours';
    if (this.repeatTarget) return 'count';
    const loop = this.activeSessionKind === 'range' ? this.isReaderLoopEnabled : this.isRepeatEnabled;
    return loop ? 'nonstop' : 'once';
  }

  /**
   * Main playback method for reader mode
   */
  private playReaderVerseRange(startVerse: number, endVerse: number, fromVerse: number = startVerse): void {
    // Stop any existing playback (including existing reader audio)
    if (this.isPlayingReaderAudio) {
      this.stopReaderAudio();
    }
    if (this.isPlayingAssignmentAudio) {
      this.stopAssignmentAudio();
    }
    if (this.isPlayingFullSurah) {
      this.stopFullSurah();
    }
    
    // Clear any residual audio player state without treating it as an interruption
    this.suppressResume = true;
    this.cancelResumeLoop();
    if (this.audioPlayer) {
      this.audioPlayer.pause();
      this.audioPlayer.currentTime = 0;
    }
    this.suppressResume = false;
    this.isPlaying = false;
    this.audioPaused = true;

    // Build playlist
    this.readerAudioPlaylist = [];
    for (let v = startVerse; v <= endVerse; v++) {
      this.readerAudioPlaylist.push(v);
    }
    
    if (this.readerAudioPlaylist.length === 0) {
      this.toastService.showError('No verses to play');
      return;
    }
    
    const firstIndex = Math.max(0, this.readerAudioPlaylist.indexOf(fromVerse));

    // Scroll to first verse
    setTimeout(() => {
      this.scrollToVerse(this.readerAudioPlaylist[firstIndex] ?? startVerse);
    }, 100);
    
    // Minimize controls if desktop
    if (!this.isMobile && !this.isMainControlsMinimized) {
      this.isMainControlsMinimized = true;
    }
    
    // Start playback
    this.isAudioPlayerMinimized = false;
    this.isPlayingReaderAudio = true;
    this.currentReaderVerseIndex = firstIndex;
    this.armListeningSession('range', startVerse, endVerse);
    this.changeDetector.markForCheck();
    
    // Start playing the sequence
    this.playReaderVerseSequence(this.currentSurah, this.readerAudioPlaylist, firstIndex, true);
  }

  /**
   * Sequential verse playback for reader mode
   */
  private async playReaderVerseSequence(
    surah: number, 
    verses: number[], 
    currentIndex: number, 
    autoScroll: boolean = false
  ): Promise<void> {
    const generation = ++this.readerGeneration;
    // Check if playback stopped or completed
    if (!this.isPlayingReaderAudio) {
      // Manually stopped
      this.isPlayingReaderAudio = false;
      this.currentReaderVerseIndex = 0;
      this.currentPlayingVerse = null;
      
      // IMPORTANT: Clear audio player state to prevent old player from showing
      this.isPlaying = false;
      this.audioPaused = true;
      
      // Remove highlight
      document.querySelectorAll('.currently-playing-verse').forEach(el => {
        el.classList.remove('currently-playing-verse');
      });
      this.changeDetector.markForCheck();
      return;
    }
    
    // Check if reached end of playlist
    if (currentIndex >= verses.length) {
      this.tickSessionClock();
      if (this.repeatTarget && !this.finishingCurrentUnit && !this.stopAtEndOfSurahPass) {
        this.repeatPassesDone += 1;
        if (this.repeatPassesDone >= this.repeatTarget) {
          this.completeRepeatCount();
          return;
        }
        this.changeDetector.markForCheck();
        await new Promise(resolve => setTimeout(resolve, 500));
        if (generation !== this.readerGeneration || !this.isPlayingReaderAudio) return;
        this.playReaderVerseSequence(surah, verses, 0, autoScroll);
        return;
      }
      const keepLooping = this.isReaderLoopEnabled && !this.finishingCurrentUnit && !this.stopAtEndOfSurahPass;
      if (keepLooping) {
        // Loop back to beginning
        await new Promise(resolve => setTimeout(resolve, 500)); // Brief pause before looping
        if (generation !== this.readerGeneration || !this.isPlayingReaderAudio) return;
        this.playReaderVerseSequence(surah, verses, 0, autoScroll);
      } else if (this.finishingCurrentUnit || this.stopAtEndOfSurahPass) {
        this.completeTimedPlayback();
      } else {
        // End playback
        this.endActivePlay('completed');
        this.wantsPlayback = false;
        this.intentionalPause = true;
        this.stopSessionClock();
        this.releaseAudioFocus();
        this.isPlayingReaderAudio = false;
        this.currentReaderVerseIndex = 0;
        this.currentPlayingVerse = null;
        
        // Clear audio player state
        this.isPlaying = false;
        this.audioPaused = true;
        
        // Remove highlight
        document.querySelectorAll('.currently-playing-verse').forEach(el => {
          el.classList.remove('currently-playing-verse');
        });
        this.changeDetector.markForCheck();
      }
      return;
    }

    const verseNumber = verses[currentIndex];
    const verse = this.verses.find(v => v.number === verseNumber);
    
    if (!verse) {
      console.warn(`Verse ${verseNumber} not found in verses array, skipping...`);
      // Try to continue with next verse instead of stopping
      await this.playReaderVerseSequence(surah, verses, currentIndex + 1, autoScroll);
      return;
    }

    // Scroll and highlight
    if (autoScroll) {
      this.scrollToVerse(verseNumber);
      this.highlightCurrentVerse(verseNumber);
    }

    // Get audio URL
    const verseKey = `${surah}:${verseNumber}`;
    const audioUrl = this.quranService.getVerseAudioUrl(this.selectedReciter.id, verseKey);
    
    if (!audioUrl) {
      console.error(`Could not get audio URL for ${verseKey}`);
      await this.playReaderVerseSequence(surah, verses, currentIndex + 1, autoScroll);
      return;
    }

    // Update display
    const surahDetails = this.surahs.find(s => s.number === surah);
    const surahName = surahDetails?.englishName || `Surah ${surah}`;
    const arabicName = surahDetails?.name || '';
    const surahDisplayName = arabicName ? `${surahName} (${arabicName})` : surahName;
    
    this.currentlyPlaying = `${surahDisplayName} - Verse ${verseNumber}`;
    this.currentPlayingVerse = verseNumber;
    this.currentReaderVerseIndex = currentIndex;

    if (generation !== this.readerGeneration || !this.isPlayingReaderAudio) return;

    // Create new audio element
    this.silenceCurrentAudio();
    const audio = new Audio(audioUrl);
    this.audioPlayer = audio;
    this.currentAudioUrl = audioUrl;
    this.setupAudioEvents(false);
    this.isPlaying = true;
    this.audioPaused = false;

    try {
      // Wait for audio to load
      await new Promise<void>((resolve, reject) => {
        audio.addEventListener('loadeddata', () => resolve(), { once: true });
        audio.addEventListener('error', reject, { once: true });
        audio.load();
      });

      if (generation !== this.readerGeneration || !this.isPlayingReaderAudio) return;

      // Set up ended event before playing
      audio.addEventListener('ended', async () => {
        if (generation !== this.readerGeneration || !this.isPlayingReaderAudio) return;

        this.tickSessionClock();
        if (this.finishingCurrentUnit) {
          this.completeTimedPlayback();
          return;
        }
        
        // Wait 300ms before next verse
        await new Promise(resolve => setTimeout(resolve, 300));
        if (generation !== this.readerGeneration || !this.isPlayingReaderAudio) return;
        
        // Play next verse
        await this.playReaderVerseSequence(surah, verses, currentIndex + 1, autoScroll);
      }, { once: true });

      // Play the audio
      await audio.play();
      this.changeDetector.markForCheck();

    } catch (error) {
      console.error(`Error playing verse ${verseKey}:`, error);
      await this.playReaderVerseSequence(surah, verses, currentIndex + 1, autoScroll);
    }
  }

  /**
   * Stop reader audio playback
   */
  public stopReaderAudio(): void {
    this.endActivePlay('stopped');
    this.readerGeneration++;
    this.isPlayingReaderAudio = false;
    this.wantsPlayback = false;
    this.intentionalPause = true;
    this.stopSessionClock();
    this.listenRemainingLabel = '';
    this.finishingCurrentUnit = false;
    this.stopAtEndOfSurahPass = false;
    this.releaseAudioFocus();
    this.suppressResume = true;
    this.cancelResumeLoop();
    
    if (this.audioPlayer) {
      this.removeAudioEvents();
      this.audioPlayer.pause();
      this.audioPlayer.currentTime = 0;
    }
    this.suppressResume = false;
    
    this.isPlaying = false;
    this.audioPaused = true;
    this.currentPlayingVerse = null;
    this.currentReaderVerseIndex = 0;
    
    // Remove highlight
    document.querySelectorAll('.currently-playing-verse').forEach(el => {
      el.classList.remove('currently-playing-verse');
    });
    
    this.changeDetector.markForCheck();
  }

  /**
   * Pause reader audio playback
   */
  public pauseReaderAudio(): void {
    if (this.audioPlayer && !this.audioPaused) {
      this.markUserPaused();
      this.audioPlayer.pause();
      this.audioPaused = true;
      this.changeDetector.markForCheck();
    }
  }

  /**
   * Resume reader audio playback
   */
  public resumeReaderAudio(): void {
    if (this.audioPlayer && (this.audioPaused || this.audioPlayer.paused)) {
      this.markUserPlaying();
      this.audioPlayer.play().catch((error) => {
        console.error('Error resuming audio:', error);
        if (error?.name === 'NotAllowedError') {
          this.resumeBlocked = true;
          this.audioRecovering = true;
          this.scheduleResume(this.audioPlayer);
          return;
        }
        this.toastService.showError('Failed to resume audio playback');
      });
      this.audioPaused = false;
      this.changeDetector.markForCheck();
    }
  }

  /**
   * Skip to next verse in reader playback
   */
  public skipNextReaderVerse(): void {
    if (!this.isPlayingReaderAudio || this.readerAudioPlaylist.length === 0) {
      return;
    }
    
    // Stop current audio without treating the pause as a system interruption
    this.suppressResume = true;
    this.cancelResumeLoop();
    if (this.audioPlayer) {
      this.audioPlayer.pause();
      this.audioPlayer.currentTime = 0;
    }
    this.suppressResume = false;
    
    // Move to next verse
    const nextIndex = this.currentReaderVerseIndex + 1;
    
    if (nextIndex < this.readerAudioPlaylist.length) {
      // Play next verse
      this.playReaderVerseSequence(this.currentSurah, this.readerAudioPlaylist, nextIndex, true);
    } else if (this.isReaderLoopEnabled) {
      // Loop back to beginning
      this.playReaderVerseSequence(this.currentSurah, this.readerAudioPlaylist, 0, true);
    } else {
      // End of playlist, stop playback
      this.stopReaderAudio();
    }
  }

  /**
   * Skip to previous verse in reader playback
   */
  public skipPreviousReaderVerse(): void {
    if (!this.isPlayingReaderAudio || this.readerAudioPlaylist.length === 0) {
      return;
    }
    
    // Stop current audio without treating the pause as a system interruption
    this.suppressResume = true;
    this.cancelResumeLoop();
    if (this.audioPlayer) {
      this.audioPlayer.pause();
      this.audioPlayer.currentTime = 0;
    }
    this.suppressResume = false;
    
    // Move to previous verse
    const previousIndex = this.currentReaderVerseIndex - 1;
    
    if (previousIndex >= 0) {
      // Play previous verse
      this.playReaderVerseSequence(this.currentSurah, this.readerAudioPlaylist, previousIndex, true);
    } else if (this.isReaderLoopEnabled) {
      // Loop to end
      this.playReaderVerseSequence(this.currentSurah, this.readerAudioPlaylist, this.readerAudioPlaylist.length - 1, true);
    } else {
      // Already at beginning, stay at first verse
      this.playReaderVerseSequence(this.currentSurah, this.readerAudioPlaylist, 0, true);
    }
  }

  /**
   * Toggle loop mode for reader playback
   */
  public toggleReaderLoop(): void {
    this.repeatTarget = null;
    this.isReaderLoopEnabled = !this.isReaderLoopEnabled;
    this.toastService.success(
      this.isReaderLoopEnabled ? 'Loop on. This passage will keep playing.' : 'Loop off.'
    );
    if (this.isReaderLoopEnabled && this.wantsPlayback) {
      this.sessionPendingRemember = true;
      this.notePlaybackStarted();
    }
    this.changeDetector.markForCheck();
  }

  get quranPlayerActive(): boolean {
    if (this.isPlayingAssignmentAudio) return false;
    if (this.isPlayingReaderAudio || this.isPlayingFullSurah) return true;
    return this.wantsPlayback || this.isPlaying;
  }

  get showQuranPlayer(): boolean {
    return this.quranPlayerActive && !this.isAudioPlayerMinimized;
  }

  get quranPlayerMinimized(): boolean {
    return this.quranPlayerActive && this.isAudioPlayerMinimized;
  }

  get playerTitle(): string {
    return this.currentSurahDetails?.englishName || `Surah ${this.currentSurah}`;
  }

  get playerArabicName(): string {
    return this.currentSurahDetails?.name || '';
  }

  get playerSubtitle(): string {
    const reciter = this.selectedReciter?.name || 'Reciter';
    if (this.isPlayingReaderAudio && this.readerAudioPlaylist.length) {
      const start = this.readerAudioPlaylist[0];
      const end = this.readerAudioPlaylist[this.readerAudioPlaylist.length - 1];
      const range = start === end ? `Verse ${start}` : `Verses ${start}–${end}`;
      return `${range} · ${this.currentReaderVerseIndex + 1} of ${this.readerAudioPlaylist.length} · ${reciter}`;
    }
    if (this.isPlayingFullSurah) return `Full surah · ${reciter}`;
    if (this.currentPlayingVerse) return `Verse ${this.currentPlayingVerse} · ${reciter}`;
    return reciter;
  }

  get playerRepeatOn(): boolean {
    return this.isPlayingReaderAudio ? this.isReaderLoopEnabled : this.isRepeatEnabled;
  }

  /** Whether the player is locked to a single verse (repeat / count on one ayah). */
  get isSingleVerseMode(): boolean {
    if (this.activeSessionKind === 'verse') return true;
    if (this.isPlayingReaderAudio && this.readerAudioPlaylist.length === 1) return true;
    return false;
  }

  playerSkipLabel(direction: -1 | 1): string {
    if (this.isSingleVerseMode) return direction < 0 ? '−5s' : '+5s';
    if (this.isPlayingFullSurah && !this.isPlayingReaderAudio) return direction < 0 ? '−10s' : '+10s';
    return direction < 0 ? 'Prev' : 'Next';
  }

  get repeatProgressLabel(): string {
    if (!this.repeatTarget) return '';
    const current = Math.min(this.repeatPassesDone + 1, this.repeatTarget);
    return `${current} of ${this.repeatTarget}`;
  }

  /**
   * The scrubber covers every repetition when each pass is one audio file (a single ayah or the
   * whole-surah recording). Multi-ayah ranges load one file per ayah, so their total is unknown.
   */
  get sessionSpansPasses(): boolean {
    if (!this.repeatTarget || this.repeatTarget <= 1) return false;
    if (!this.audioPlayer || !Number.isFinite(this.audioPlayer.duration) || !this.audioPlayer.duration) return false;
    return !this.isPlayingReaderAudio || this.readerAudioPlaylist.length === 1;
  }

  /** Progress 0–100 spanning the full session (all repetitions). */
  get sessionProgress(): number {
    if (!this.sessionSpansPasses || !this.repeatTarget) return this.progress;
    const perPass = 100 / this.repeatTarget;
    const passes = Math.min(this.repeatPassesDone, this.repeatTarget - 1);
    return Math.min(100, passes * perPass + (this.progress / 100) * perPass);
  }

  /** Elapsed time label spanning the full session. */
  get sessionCurrentTime(): string {
    if (!this.sessionSpansPasses || !this.repeatTarget) return this.currentTime;
    const passes = Math.min(this.repeatPassesDone, this.repeatTarget - 1);
    return this.formatTime(passes * this.audioPlayer.duration + (this.audioPlayer.currentTime || 0));
  }

  /** Total duration label spanning the full session. */
  get sessionDuration(): string {
    if (!this.sessionSpansPasses || !this.repeatTarget) return this.duration;
    return this.formatTime(this.audioPlayer.duration * this.repeatTarget);
  }

  formatHours(hours: number | null): string {
    return hours == null ? 'Until you stop' : ListeningHistoryService.formatHours(hours);
  }

  playedAgo(timestamp: number): string {
    const minutes = Math.round((Date.now() - timestamp) / 60000);
    if (minutes < 1) return 'Just now';
    if (minutes < 60) return `${minutes} min ago`;
    const hours = Math.round(minutes / 60);
    if (hours < 24) return `${hours} hr ago`;
    const days = Math.round(hours / 24);
    return days === 1 ? 'Yesterday' : `${days} days ago`;
  }

  toggleHistoryInDialog(): void {
    this.showHistoryInDialog = !this.showHistoryInDialog;
  }

  toggleSequenceDetails(id: string): void {
    this.expandedSequenceId = this.expandedSequenceId === id ? null : id;
  }

  openPlayerSheet(sheet: 'timer' | 'history'): void {
    this.playerSheet = this.playerSheet === sheet ? 'none' : sheet;
    if (sheet === 'timer') {
      this.listenMode = this.currentListenMode();
      if (this.listenHours) this.listenHoursDraft = this.listenHours;
      if (this.repeatTarget) this.repeatCountDraft = this.repeatTarget;
    }
    if (sheet === 'history') {
      this.listeningHistory = this.listeningHistoryService.list();
      this.expandedSequenceId = null;
    }
    this.changeDetector.markForCheck();
  }

  /** Applies the mode picked in the player's sheet to the recitation that is already playing. */
  applyModeToCurrentSession(): void {
    if (this.listenMode === 'hours') {
      this.setListenHours(this.listenHoursDraft);
      return;
    }
    this.listenHours = null;
    this.finishingCurrentUnit = false;
    this.stopAtEndOfSurahPass = false;
    this.timedCompletionAnnounced = false;
    this.repeatTarget = this.listenMode === 'count' ? this.clampRepeatCount(this.repeatCountDraft) : null;
    this.repeatPassesDone = 0;
    const loop = this.listenMode === 'nonstop';
    this.isRepeatEnabled = loop;
    this.isReaderLoopEnabled = loop;
    if (this.audioPlayer && !this.isPlayingReaderAudio) this.audioPlayer.loop = this.nativeLoopAllowed;
    if (this.wantsPlayback) {
      this.restartSessionClock();
      this.sessionPendingRemember = true;
      this.notePlaybackStarted();
    }
    this.playerSheet = 'none';
    this.changeDetector.markForCheck();
  }

  setListenHours(hours: number | null): void {
    if (hours != null) {
      const rounded = Math.round(hours * 100) / 100;
      if (!Number.isFinite(rounded) || rounded < 0.25 || rounded > 24) {
        this.toastService.showError('Enter a time between 0.25 and 24 hours.');
        return;
      }
      hours = rounded;
    }
    this.listenHours = hours;
    this.listenMode = hours != null ? 'hours' : this.listenMode;
    this.repeatTarget = null;
    this.repeatPassesDone = 0;
    this.finishingCurrentUnit = false;
    this.stopAtEndOfSurahPass = false;
    this.timedCompletionAnnounced = false;
    if (hours != null && this.wantsPlayback) {
      if (this.isPlayingReaderAudio || this.activeSessionKind === 'range') this.isReaderLoopEnabled = true;
      if (!this.isPlayingReaderAudio) this.isRepeatEnabled = true;
      this.restartSessionClock();
      this.sessionPendingRemember = true;
      this.notePlaybackStarted();
    } else if (this.wantsPlayback) {
      this.restartSessionClock();
    }
    if (this.audioPlayer && !this.isPlayingReaderAudio) this.audioPlayer.loop = this.nativeLoopAllowed;
    this.playerSheet = 'none';
    this.changeDetector.markForCheck();
  }

  togglePlayerRepeat(): void {
    if (this.isPlayingReaderAudio) this.toggleReaderLoop();
    else this.toggleRepeat();
  }

  onPlayerPlayPause(): void {
    const audio = this.audioPlayer;
    const shouldPlay = this.audioPaused || this.audioRecovering || !audio || audio.paused;
    if (shouldPlay) {
      if (this.isPlayingReaderAudio) this.resumeReaderAudio();
      else this.togglePlay();
      return;
    }
    if (this.isPlayingReaderAudio) this.pauseReaderAudio();
    else this.togglePlay();
  }

  playerSkip(direction: -1 | 1): void {
    if (this.isSingleVerseMode) {
      if (!this.audioPlayer) return;
      const delta = direction < 0 ? -5 : 5;
      this.audioPlayer.currentTime = Math.max(0, Math.min(this.audioPlayer.duration || 0, this.audioPlayer.currentTime + delta));
      return;
    }
    if (this.isPlayingFullSurah && !this.isPlayingReaderAudio) {
      if (direction < 0) this.skipBackward();
      else this.skipForward();
      return;
    }
    if (this.isPlayingReaderAudio) {
      if (direction < 0) this.skipPreviousReaderVerse();
      else this.skipNextReaderVerse();
      return;
    }
    this.playAdjacentVerse(direction);
  }

  toggleMute(): void {
    this.playerMuted = !this.playerMuted;
    if (this.audioPlayer) this.audioPlayer.muted = this.playerMuted;
  }

  closeQuranPlayer(): void {
    this.stopPoint = this.pendingContinue ? null : this.buildResumePoint();
    this.playerSheet = 'none';
    this.wantsPlayback = false;
    this.intentionalPause = true;
    this.sessionPendingRemember = false;
    this.cancelResumeLoop();
    this.stopSessionClock();
    this.finishingCurrentUnit = false;
    this.stopAtEndOfSurahPass = false;
    this.listenRemainingLabel = '';
    this.audioRecovering = false;
    this.resumeBlocked = false;
    this.releaseAudioFocus();
    if (this.isPlayingReaderAudio) this.stopReaderAudio();
    if (this.isPlayingAssignmentAudio) this.stopAssignmentAudio();
    this.stopAndCloseAudioPlayer();
    this.changeDetector.markForCheck();
  }

  async replayListeningSession(session: ListeningSequence): Promise<void> {
    this.playerSheet = 'none';
    this.showHistoryInDialog = false;
    this.closePlaybackOptions();
    if (session.hours) this.listenHoursDraft = session.hours;
    if (session.repeatCount) this.repeatCountDraft = session.repeatCount;
    this.applyListenMode(session.mode);

    const reciter = this.reciters.find(item => item.id === session.reciterId);
    if (reciter && reciter.id !== this.selectedReciter?.id) {
      this.selectedReciter = reciter;
      this.savePreferences();
    }

    if (this.currentSurah !== session.surah || !this.verses?.length) {
      try {
        await firstValueFrom(this.loadSurah(session.surah));
      } catch {
        this.toastService.showError('Could not load that surah.');
        return;
      }
    }

    if (session.kind === 'surah') {
      this.playFullSurah();
      return;
    }

    if (session.kind === 'verse' && session.startVerse) {
      const verse = this.verses.find(item => Number(item.number) === Number(session.startVerse));
      if (!verse) {
        this.toastService.showError('That verse is not available.');
        return;
      }
      await this.playVerseAudio(verse);
      return;
    }

    const start = session.startVerse || 1;
    const end = session.endVerse || this.verses.length;
    this.playReaderVerseRange(start, end);
  }

  removeListeningSession(id: string, event: Event): void {
    event.stopPropagation();
    this.listeningHistoryService.remove(id);
    this.listeningHistory = this.listeningHistoryService.list();
  }

  clearListeningHistory(): void {
    if (!confirm('Clear all listening history?')) return;
    this.listeningHistoryService.clear();
    this.listeningHistory = [];
  }

  private playAdjacentVerse(direction: -1 | 1): void {
    if (this.isSingleVerseMode) return;
    const current = Number(this.currentPlayingVerse || this.currentVerse || 1);
    const verse = this.verses.find(item => Number(item.number) === current + direction);
    if (!verse) return;
    this.preserveListeningClock = true;
    this.playVerseAudio(verse);
  }

  private installPlaybackGuards(): void {
    if (this.playbackGuardsInstalled || typeof document === 'undefined') return;
    this.playbackGuardsInstalled = true;
    document.addEventListener('visibilitychange', this.onForegroundAudio);
    window.addEventListener('pageshow', this.onForegroundAudio);
    window.addEventListener('focus', this.onForegroundAudio);
    window.addEventListener('pagehide', this.onPageHide);
  }

  private teardownPlaybackGuards(): void {
    this.saveListenedTime();
    this.saveResumePoint();
    this.endActivePlay('left');
    this.listeningHistoryService.flush();
    this.wantsPlayback = false;
    this.intentionalPause = true;
    this.cancelResumeLoop();
    this.stopSessionClock();
    this.releaseAudioFocus();
    if (!this.playbackGuardsInstalled || typeof document === 'undefined') return;
    document.removeEventListener('visibilitychange', this.onForegroundAudio);
    window.removeEventListener('pageshow', this.onForegroundAudio);
    window.removeEventListener('focus', this.onForegroundAudio);
    window.removeEventListener('pagehide', this.onPageHide);
    this.playbackGuardsInstalled = false;
  }

  private silenceCurrentAudio(): void {
    const audio = this.audioPlayer;
    if (!audio) return;
    this.suppressResume = true;
    this.cancelResumeLoop();
    this.removeAudioEvents();
    try {
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
    } catch {
      /* element already stopped */
    }
    this.suppressResume = false;
  }

  private armListeningSession(kind: ListeningKind, start: number | null, end: number | null): void {
    const preserve = this.preserveListeningClock;
    this.preserveListeningClock = false;
    this.activeSessionKind = kind;
    this.activeSessionStart = start;
    this.activeSessionEnd = end;
    const lastVerse = this.verses?.length || 0;
    this.sessionFinishesSurah = kind === 'surah' || (kind === 'range' && start === 1 && end != null && lastVerse > 0 && end >= lastVerse);
    this.wantsPlayback = true;
    this.intentionalPause = false;
    this.isAudioPlayerMinimized = this.isAudioPlayerMinimized && this.isMushafView && kind === 'verse';
    if (this.listenHours != null && this.listenHours > 0) {
      if (kind === 'range') this.isReaderLoopEnabled = true;
      else this.isRepeatEnabled = true;
    } else if (this.repeatTarget) {
      this.isReaderLoopEnabled = false;
      this.isRepeatEnabled = false;
    }
    if (!this.preserveRepeatProgress) this.repeatPassesDone = 0;
    this.preserveRepeatProgress = false;
    if (!preserve) {
      this.sessionPendingRemember = true;
      this.finishingCurrentUnit = false;
      this.stopAtEndOfSurahPass = false;
      this.timedCompletionAnnounced = false;
      this.restartSessionClock();
    }
    this.configureAudioSessionType();
  }

  private restartSessionClock(): void {
    this.stopSessionClock();
    this.timerFrozenAt = null;
    this.listenRemainingLabel = '';
    if (this.listenHours == null || this.listenHours <= 0 || !this.wantsPlayback) {
      this.sessionStartedAt = null;
      this.sessionLimitMs = null;
      return;
    }
    this.sessionStartedAt = Date.now();
    this.sessionLimitMs = this.listenHours * 60 * 60 * 1000;
    this.sessionClock = setInterval(() => this.tickSessionClock(), 1000);
    this.tickSessionClock();
  }

  private stopSessionClock(): void {
    if (this.sessionClock) {
      clearInterval(this.sessionClock);
      this.sessionClock = null;
    }
    this.sessionStartedAt = null;
    this.sessionLimitMs = null;
    this.timerFrozenAt = null;
  }

  private tickSessionClock(): void {
    if (this.timerFrozenAt != null || !this.sessionLimitMs || !this.sessionStartedAt) return;
    const remaining = this.sessionLimitMs - (Date.now() - this.sessionStartedAt);
    if (remaining <= 0) {
      if (!this.finishingCurrentUnit && !this.stopAtEndOfSurahPass) {
        if (this.sessionFinishesSurah) {
          this.stopAtEndOfSurahPass = true;
          this.listenRemainingLabel = 'Finishing this surah';
        } else {
          this.finishingCurrentUnit = true;
          this.listenRemainingLabel = 'Finishing this verse';
        }
        this.releaseLoopForGracefulStop();
      }
      this.changeDetector.markForCheck();
      return;
    }
    this.listenRemainingLabel = this.formatRemaining(remaining);
    this.changeDetector.markForCheck();
  }

  private formatRemaining(ms: number): string {
    const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    if (hours > 0) return minutes > 0 ? `${hours}h ${minutes}m left` : `${hours}h left`;
    if (minutes > 0) return `${minutes}m ${seconds.toString().padStart(2, '0')}s left`;
    return `${seconds}s left`;
  }

  private releaseLoopForGracefulStop(): void {
    if (this.audioPlayer?.loop) this.audioPlayer.loop = false;
  }

  /**
   * Timed sessions never use the element's native loop. Phones suspend timers while the
   * screen is locked, so the time limit is enforced from the `ended` event of each pass instead.
   */
  private get nativeLoopAllowed(): boolean {
    return this.isRepeatEnabled
      && this.sessionLimitMs == null
      && (this.listenHours == null || this.listenHours <= 0)
      && !this.finishingCurrentUnit
      && !this.stopAtEndOfSurahPass;
  }

  private lastDeadlineCheck = 0;

  private checkSessionDeadline(): void {
    const now = Date.now();
    if (now - this.lastDeadlineCheck < 1000) return;
    this.lastDeadlineCheck = now;
    this.tickSessionClock();
  }

  private freezeListeningTimer(): void {
    if (this.timerFrozenAt == null && this.sessionStartedAt != null) {
      this.timerFrozenAt = Date.now();
    }
  }

  private thawListeningTimer(): void {
    if (this.timerFrozenAt != null && this.sessionStartedAt != null) {
      this.sessionStartedAt += Date.now() - this.timerFrozenAt;
    }
    this.timerFrozenAt = null;
  }

  private markUserPaused(): void {
    this.intentionalPause = true;
    this.freezeListeningTimer();
    this.audioRecovering = false;
  }

  private markUserPlaying(): void {
    this.intentionalPause = false;
    this.wantsPlayback = true;
    this.thawListeningTimer();
    this.configureAudioSessionType();
  }

  private notePlaybackStarted(): void {
    if (!this.sessionPendingRemember || !this.activeSessionKind) return;
    this.sessionPendingRemember = false;
    const resume = this.pendingContinue;
    this.pendingContinue = null;
    this.endActivePlay('stopped');
    const current = this.currentSequenceInput();
    this.pendingResume = null;
    if (resume && this.isSameSession(resume.sequence, current)) {
      this.activePlay = this.listeningHistoryService.continuePlay(resume)
        ?? this.listeningHistoryService.startPlay(resume.sequence);
      this.activeSequence = resume.sequence;
    } else {
      this.pendingSeekSec = null;
      this.activePlay = this.listeningHistoryService.startPlay(current);
      this.activeSequence = current;
    }
    this.listeningHistory = this.listeningHistoryService.list();
    this.startListenMeter();
    this.saveResumePoint();
  }

  private currentSequenceInput(): ListeningSequenceInput {
    const mode = this.currentListenMode();
    return {
      surah: this.currentSurah,
      surahEnglish: this.currentSurahDetails?.englishName || `Surah ${this.currentSurah}`,
      surahArabic: this.currentSurahDetails?.name || '',
      reciterId: this.selectedReciter?.id ?? 0,
      reciterName: this.selectedReciter?.name || '',
      kind: this.activeSessionKind || 'verse',
      startVerse: this.activeSessionStart,
      endVerse: this.activeSessionEnd,
      mode,
      hours: mode === 'hours' ? this.listenHours : null,
      repeatCount: mode === 'count' ? this.repeatTarget : null,
    };
  }

  /** Same recitation and mode; hours may differ because a resumed session only gets the time that was left. */
  private isSameSession(a: ListeningSequenceInput, b: ListeningSequenceInput): boolean {
    return a.surah === b.surah
      && a.kind === b.kind
      && (a.startVerse ?? null) === (b.startVerse ?? null)
      && (a.endVerse ?? null) === (b.endVerse ?? null)
      && a.reciterId === b.reciterId
      && a.mode === b.mode
      && (a.mode !== 'count' || a.repeatCount === b.repeatCount);
  }

  /** Mobile browsers can freeze the page instead of closing it; reopen the play if the audio carries on. */
  private reopenPlayAfterPageCache(): void {
    const left = this.playLeftOnHide;
    this.playLeftOnHide = null;
    if (!left || this.activePlay || !this.wantsPlayback) return;
    this.activePlay = this.listeningHistoryService.continuePlay({ sequenceId: left.play.sequenceId, playStartedAt: left.play.startedAt });
    if (!this.activePlay) return;
    this.activeSequence = left.sequence;
    this.startListenMeter();
  }

  /** Counts only time the audio is actually playing, so pauses and interruptions are excluded. */
  private startListenMeter(): void {
    this.listenMeterLast = Date.now();
    this.listenMeterPendingMs = 0;
    if (this.listenMeter) return;
    this.ngZone.runOutsideAngular(() => {
      this.listenMeter = setInterval(() => this.tickListenMeter(), 1000);
    });
  }

  private resumeSaveCounter = 0;

  private tickListenMeter(): void {
    this.measureListening();
    if (this.listenMeterPendingMs >= 5000) this.flushProgress();
    this.resumeSaveCounter++;
    if (this.resumeSaveCounter >= 10) {
      this.resumeSaveCounter = 0;
      this.saveResumePoint();
    }
  }

  private measureListening(): void {
    const now = Date.now();
    const audio = this.audioPlayer;
    // Background tabs throttle timers; cap the gap so a sleeping device is not counted.
    if (this.activePlay && audio && !audio.paused && !audio.ended) {
      this.listenMeterPendingMs += Math.min(now - this.listenMeterLast, 5 * 60 * 1000);
    }
    this.listenMeterLast = now;
  }

  private flushProgress(): void {
    if (!this.activePlay) return;
    this.measureListening();
    const verse = this.nowPlayingVerse();
    this.listeningHistoryService.updatePlay(this.activePlay, {
      addMs: this.listenMeterPendingMs > 0 ? this.listenMeterPendingMs : undefined,
      lastVerse: verse ?? undefined,
    });
    this.listenMeterPendingMs = 0;
  }

  private saveListenedTime(): void {
    this.flushProgress();
  }

  /**
   * Only finishing clears the saved spot. Stopping or closing the player keeps it and shows
   * "Continue where you left off" until the listener dismisses it or finishes the recitation.
   */
  private endActivePlay(reason?: 'completed' | 'stopped' | 'left'): void {
    const stopPoint = this.stopPoint;
    this.stopPoint = null;
    if (reason === 'stopped' && !this.activePlay && this.pendingContinue) {
      // "Continue" was pressed but the audio never started; offer it again.
      this.pendingResume = this.pendingContinue;
      this.pendingContinue = null;
      this.pendingSeekSec = null;
    }
    if (this.activePlay) {
      this.measureListening();
      const verse = this.nowPlayingVerse();
      const point = reason === 'stopped' ? stopPoint ?? this.buildResumePoint() : null;
      this.listeningHistoryService.updatePlay(this.activePlay, {
        addMs: this.listenMeterPendingMs > 0 ? this.listenMeterPendingMs : undefined,
        lastVerse: verse ?? undefined,
        endReason: reason,
      });
      this.listenMeterPendingMs = 0;
      if (reason === 'completed') {
        this.listeningHistoryService.clearResumePoint();
        this.pendingResume = null;
      } else if (point) {
        this.listeningHistoryService.saveResumePoint(point);
        this.pendingResume = point;
      }
      this.activePlay = null;
      this.activeSequence = null;
      this.listeningHistory = this.listeningHistoryService.list();
    }
    if (this.listenMeter) {
      clearInterval(this.listenMeter);
      this.listenMeter = null;
    }
  }

  /** The ayah the listener is hearing right now, to show in history. */
  private nowPlayingVerse(): number | null {
    if (this.isPlayingReaderAudio && this.currentPlayingVerse) return this.currentPlayingVerse;
    if (this.isPlayingFullSurah && this.currentRecitingVerse) return this.currentRecitingVerse;
    return this.currentPlayingVerse ?? null;
  }

  /** Saves a resume point so the same session can continue even if the browser closes. */
  private saveResumePoint(): void {
    // A "Continue" that has not started yet keeps its saved spot.
    if (this.pendingContinue) return;
    const point = this.buildResumePoint();
    if (point) this.listeningHistoryService.saveResumePoint(point);
  }

  private buildResumePoint(): ListeningResumePoint | null {
    if (!this.activePlay) return null;
    const elapsed = this.sessionStartedAt ? (this.timerFrozenAt ?? Date.now()) - this.sessionStartedAt : 0;
    return {
      sequenceId: this.activePlay.sequenceId,
      playStartedAt: this.activePlay.startedAt,
      sequence: this.activeSequence ?? this.currentSequenceInput(),
      audioUrl: this.currentAudioUrl,
      verse: this.nowPlayingVerse(),
      positionSec: this.audioPlayer && Number.isFinite(this.audioPlayer.currentTime) ? this.audioPlayer.currentTime : 0,
      passesDone: this.repeatPassesDone,
      remainingMs: this.sessionLimitMs && this.sessionStartedAt ? Math.max(0, this.sessionLimitMs - elapsed) : null,
      savedAt: Date.now(),
    };
  }

  private configureAudioSessionType(): void {
    const session = (navigator as Navigator & { audioSession?: { type?: string } }).audioSession;
    try {
      if (session) session.type = 'playback';
    } catch {
      /* browsers without the Audio Session API keep using media session + resume */
    }
  }

  private ensureAudioKeepAlive(): void {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    if (!this.keepAliveCtx || this.keepAliveCtx.state === 'closed') {
      const ctx = new AudioCtx();
      const oscillator = ctx.createOscillator();
      const gain = ctx.createGain();
      gain.gain.value = 0.00001;
      oscillator.frequency.value = 20;
      oscillator.connect(gain);
      gain.connect(ctx.destination);
      oscillator.start();
      this.keepAliveCtx = ctx;
      this.keepAliveNodes = {
        stop: () => {
          try { oscillator.stop(); } catch { /* already stopped */ }
        }
      };
      ctx.onstatechange = () => {
        const state = ctx.state as string;
        if ((state === 'suspended' || state === 'interrupted') && this.wantsPlayback && !this.intentionalPause) {
          ctx.resume().catch(() => undefined);
          this.recoverFromInterruption();
        }
      };
    }
    const state = this.keepAliveCtx.state as string;
    if (state === 'suspended' || state === 'interrupted') {
      this.keepAliveCtx.resume().catch(() => undefined);
    }
  }

  private releaseAudioFocus(): void {
    this.cancelResumeLoop();
    try { this.keepAliveNodes?.stop(); } catch { /* already stopped */ }
    this.keepAliveNodes = null;
    const ctx = this.keepAliveCtx;
    this.keepAliveCtx = null;
    if (ctx) {
      ctx.onstatechange = null;
      ctx.close().catch(() => undefined);
    }
    const session = (navigator as Navigator & { audioSession?: { type?: string } }).audioSession;
    try {
      if (session) session.type = 'auto';
    } catch { /* optional */ }
    try {
      if ('mediaSession' in navigator) {
        navigator.mediaSession.playbackState = 'none';
        navigator.mediaSession.metadata = null;
        navigator.mediaSession.setActionHandler('play', null);
        navigator.mediaSession.setActionHandler('pause', null);
        navigator.mediaSession.setActionHandler('stop', null);
        navigator.mediaSession.setActionHandler('previoustrack', null);
        navigator.mediaSession.setActionHandler('nexttrack', null);
      }
    } catch { /* optional */ }
  }

  private updateMediaSession(): void {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: this.currentlyPlaying || this.playerTitle,
        artist: this.selectedReciter?.name || 'Quran',
        album: this.playerArabicName ? `${this.playerTitle} · ${this.playerArabicName}` : this.playerTitle,
      });
      navigator.mediaSession.playbackState = this.audioPaused ? 'paused' : 'playing';
      navigator.mediaSession.setActionHandler('play', () => this.ngZone.run(() => {
        const audio = this.audioPlayer;
        this.markUserPlaying();
        if (audio?.paused) {
          audio.play().catch(() => this.scheduleResume(audio));
        }
      }));
      navigator.mediaSession.setActionHandler('pause', () => this.ngZone.run(() => {
        this.markUserPaused();
        this.audioPlayer?.pause();
      }));
      navigator.mediaSession.setActionHandler('stop', () => this.ngZone.run(() => this.closeQuranPlayer()));
      navigator.mediaSession.setActionHandler('previoustrack', () => this.ngZone.run(() => this.playerSkip(-1)));
      navigator.mediaSession.setActionHandler('nexttrack', () => this.ngZone.run(() => this.playerSkip(1)));
    } catch {
      /* lock-screen controls are optional */
    }
  }

  private cancelResumeLoop(): void {
    if (this.resumeTimer != null) {
      clearTimeout(this.resumeTimer);
      this.resumeTimer = null;
    }
  }

  private scheduleResume(audio: HTMLAudioElement): void {
    if (!this.wantsPlayback || this.intentionalPause || this.suppressResume) return;
    if (this.resumeTimer != null) return;
    const delay = this.resumeAttempt === 0 ? 60 : Math.min(400 * this.resumeAttempt, 5000);
    this.resumeTimer = setTimeout(() => this.tryResumePlayback(audio), delay);
  }

  private tryResumePlayback(audio: HTMLAudioElement): void {
    this.resumeTimer = null;
    if (this.suppressResume || !this.wantsPlayback || this.intentionalPause) return;
    const current = this.audioPlayer;
    if (!current || current.ended) return;
    if (audio !== current) {
      if (current.paused) this.scheduleResume(current);
      return;
    }
    if (!current.paused) {
      this.resumeAttempt = 0;
      this.audioRecovering = false;
      this.resumeBlocked = false;
      return;
    }
    this.resumeAttempt += 1;
    if (this.resumeAttempt > 1) {
      this.audioPaused = true;
      this.audioRecovering = true;
      this.changeDetector.markForCheck();
    }
    current.play().then(() => {
      this.resumeAttempt = 0;
      this.audioRecovering = false;
      this.resumeBlocked = false;
      this.ngZone.run(() => {
        this.audioPaused = false;
        this.isPlaying = true;
        this.changeDetector.markForCheck();
      });
    }).catch((error: { name?: string }) => {
      if (error?.name === 'NotAllowedError') this.resumeBlocked = true;
      this.ngZone.run(() => this.changeDetector.markForCheck());
      this.scheduleResume(current);
    });
  }

  private recoverFromInterruption(): void {
    if (!this.wantsPlayback || this.intentionalPause || this.suppressResume) return;
    const state = this.keepAliveCtx?.state as string | undefined;
    if (this.keepAliveCtx && (state === 'suspended' || state === 'interrupted')) {
      this.keepAliveCtx.resume().catch(() => undefined);
    }
    const audio = this.audioPlayer;
    if (audio && audio.paused && !audio.ended) this.scheduleResume(audio);
  }

  private completeTimedPlayback(message = 'Listening time is complete.'): void {
    if (this.timedCompletionAnnounced) return;
    this.timedCompletionAnnounced = true;
    this.endActivePlay('completed');
    this.toastService.info(message);
    this.closeQuranPlayer();
  }

  private completeRepeatCount(): void {
    const times = this.repeatTarget ?? 1;
    this.completeTimedPlayback(`Finished — played ${times} ${times === 1 ? 'time' : 'times'}.`);
  }

  /**
   * Open jump to verse dialog
   */
  public openJumpToVerseDialog(): void {
    // Initialize with current verse or first verse
    this.jumpToVerseNumber = this.currentVerse || 1;
    this.showJumpToVerseDialog = true;
    this.changeDetector.markForCheck();
  }

  /**
   * Close jump to verse dialog
   */
  public closeJumpToVerseDialog(): void {
    this.showJumpToVerseDialog = false;
  }

  /**
   * Open tajweed legend dialog
   */
  public openTajweedLegend(): void {
    // Close the settings popup first (only if it's open as a popup)
    if (this.isPopupOpen) {
      this.isPopupOpen = false;
    }
    
    this.showTajweedLegendDialog = true;
    this.changeDetector.markForCheck();
  }

  /**
   * Close tajweed legend dialog
   */
  public closeTajweedLegend(): void {
    this.showTajweedLegendDialog = false;
  }

  /**
   * Toggle tajweed colors on/off
   */
  public toggleTajweed(): void {
    this.tajweedEnabled = !this.tajweedEnabled;
    this.toastService.success(
      this.tajweedEnabled ? '🎨 Tajweed colors enabled' : '🎨 Tajweed colors disabled'
    );
    if (this.tajweedEnabled) {
      this.preloadTajweedFonts();
    }
    // Save the preference
    this.savePreferences();
    this.changeDetector.markForCheck();
  }

  /**
   * Jump to selected verse
   */
  public executeJumpToVerse(): void {
    const verseNumber = Number(this.jumpToVerseNumber);
    const targetVerse = this.verses.find(v => Number(v.number) === verseNumber);

    if (!targetVerse) {
      const maxVerse = this.verses.length
        ? Math.max(...this.verses.map(v => Number(v.number)))
        : 0;
      this.toastService.showError(
        maxVerse > 0
          ? `Please enter a verse between 1 and ${maxVerse}`
          : 'Verse not found'
      );
      return;
    }

    this.closeJumpToVerseDialog();
    this.lastClickedVerse = verseNumber;

    setTimeout(() => {
      this.scrollToVerse(verseNumber);
      this.toastService.success(`Jumped to verse ${verseNumber}`);
    }, 100);
  }

  /**
   * Seek to a position in the audio when user clicks on progress bar
   */
  public onSeek(event: MouseEvent): void {
    if (!this.audioPlayer) return;

    const progressBar = event.currentTarget as HTMLElement;
    const clickPosition = event.offsetX;
    const progressBarWidth = progressBar.offsetWidth;
    const seekPercentage = clickPosition / progressBarWidth;
    const newTime = seekPercentage * this.audioPlayer.duration;

    if (!isNaN(newTime) && isFinite(newTime)) {
      this.audioPlayer.currentTime = newTime;
      this.changeDetector.markForCheck();
    }
  }

  /**
   * Toggle homework bar between minimized and expanded
   */
  public toggleHomeworkBar(): void {
    this.homeworkBar.minimized = !this.homeworkBar.minimized;
  }

  /**
   * Play a sequence of verses one after another with auto-scroll
   */
  private async playVerseSequence(surah: number, verses: number[], currentIndex: number, autoScroll: boolean = false): Promise<void> {
    if (currentIndex >= verses.length || !this.isPlayingAssignmentAudio) {
      // Finished playing all verses or stopped
      this.isPlayingAssignmentAudio = false;
      // Expand homework bar back when playback completes
      this.homeworkBar.minimized = false;
      this.changeDetector.markForCheck();
      return;
    }

    const verseNumber = verses[currentIndex];
    const verse = this.verses.find(v => v.number === verseNumber);
    
    if (!verse) {
      // Skip to next verse if not found
      await this.playVerseSequence(surah, verses, currentIndex + 1, autoScroll);
      return;
    }

    // Scroll to the verse if auto-scroll is enabled
    if (autoScroll) {
      this.scrollToVerse(verseNumber);
      this.highlightCurrentVerse(verseNumber);
    }

    // Construct the verse key and audio URL
    const verseKey = `${surah}:${verseNumber}`;
    const audioUrl = this.quranService.getVerseAudioUrl(this.selectedReciter.id, verseKey);
    
    if (!audioUrl) {
      console.error(`Could not get audio URL for ${verseKey}`);
      await this.playVerseSequence(surah, verses, currentIndex + 1, autoScroll);
      return;
    }

    // Update the display - Ensure currentSurahDetails is loaded
    if (!this.currentSurahDetails || this.currentSurahDetails.number !== surah) {
      this.currentSurahDetails = this.surahs.find(s => s.number === surah);
    }
    
    const surahDetails = this.currentSurahDetails;
    const surahName = surahDetails?.englishName || `Surah ${surah}`;
    const arabicName = surahDetails?.name || '';
    const surahDisplayName = arabicName ? `${surahName} (${arabicName})` : surahName;
    
    this.currentlyPlaying = `${surahDisplayName} - Verse ${verseNumber} of ${verses[verses.length - 1]}`;
    this.currentPlayingVerse = verseNumber;

    try {
      this.silenceCurrentAudio();
      const audio = new Audio(audioUrl);
      this.audioPlayer = audio;
      this.setupAudioEvents(false);
      
      // Wait for the audio to be loaded
      await new Promise<void>((resolve, reject) => {
        audio.addEventListener('loadeddata', () => resolve(), { once: true });
        audio.addEventListener('error', (e) => reject(e), { once: true });
        audio.load();
      });

      // Set up the ended handler before playing
      const playNextVerse = () => {
        audio.removeEventListener('ended', playNextVerse);
        if (!this.isPlayingAssignmentAudio) return;
        // Play next verse after a small delay
        setTimeout(() => {
          this.playVerseSequence(surah, verses, currentIndex + 1, autoScroll);
        }, 300);
      };
      
      audio.addEventListener('ended', playNextVerse);

      // Play the audio
      await audio.play();
      
      this.isPlaying = true;
      this.audioPaused = false;
      this.changeDetector.markForCheck();

    } catch (error: any) {
      console.error(`Error playing verse ${verseNumber}:`, error);
      // Continue to next verse even if this one fails
      await this.playVerseSequence(surah, verses, currentIndex + 1, autoScroll);
    }
  }

  /**
   * Highlight the currently playing verse
   */
  private highlightCurrentVerse(verseNumber: number): void {
    // Remove previous highlight
    document.querySelectorAll('.currently-playing-verse').forEach(el => {
      el.classList.remove('currently-playing-verse');
    });

    // Add highlight to current verse
    const verseElement = document.getElementById(`verse-${verseNumber}`);
    if (verseElement) {
      verseElement.classList.add('currently-playing-verse');
    }
  }

  /**
   * Highlight a range of ayahs visually
   */
  private highlightAyahRange(startAyah: number, endAyah: number): void {
    // Remove any existing highlights
    document.querySelectorAll('.assignment-highlight').forEach(el => {
      el.classList.remove('assignment-highlight');
    });

    // Add highlight class to the range
    for (let ayah = startAyah; ayah <= endAyah; ayah++) {
      const verseElement = document.getElementById(`verse-${ayah}`);
      if (verseElement) {
        verseElement.classList.add('assignment-highlight');
      }
    }
  }

  /**
   * Load assignment metadata from Firestore
   */
  private async loadAssignmentMeta(aid: string): Promise<void> {
    try {
      const { doc, getDoc } = await import('@angular/fire/firestore');
      const { genericConverter } = await import('../../../models/firestore-converters');
      type Assignment = import('../../../models/classroom.models').Assignment;
      
      const assignmentRef = doc(this.firestore, `assignments/${aid}`).withConverter(
        genericConverter<Assignment>()
      );
      const snap = await getDoc(assignmentRef);
      
      if (snap.exists()) {
        const assignment = snap.data();
        this.homeworkBar = {
          visible: true,
          title: assignment.title || 'Homework',
          notes: assignment.notes,
          dueAt: assignment.dueAt?.toDate(),
          minimized: false, // Start in full mode
        };
      }
    } catch (error) {
      console.error('Error loading assignment metadata:', error);
      // Use fallback values
      this.homeworkBar = {
        visible: true,
        title: 'Homework',
        notes: 'Practice these verses.',
        minimized: false, // Start in full mode
      };
    }
  }

  /**
   * Handle assignment mode initialization
   */
  private async handleAssignmentMode(params: any): Promise<void> {
    this.isLoading = true;
    this.changeDetector.markForCheck();

    const surah = Number(params['surah'] ?? 1);
    const startAyah = Number(params['start'] ?? 1);
    const endAyah = Number(params['end'] ?? startAyah);
    this.assignmentId = params['aid'] ?? null;
    
    // Store assignment params for later use
    this.surahNumber = surah;
    this.currentSurah = surah;
    this.selectedSurah = surah;
    this.assignmentStartAyah = startAyah;
    this.assignmentEndAyah = endAyah;

    // Set view to translation mode for assignments
    this.isMushafView = false;
    
    // Minimize controls in assignment mode to show verses at the top
    this.isMainControlsMinimized = true;
    
    try {
      // Load essential data
      await Promise.all([
        this.loadSurahs(),
        this.loadTranslationsData(),
        this.loadRecitersData(),
      ]);

      // Load assignment metadata if available
      if (this.assignmentId) {
        await this.loadAssignmentMeta(this.assignmentId);
      } else {
        // Fallback if no assignment ID
        this.homeworkBar = {
          visible: true,
          title: 'Quran Practice',
          notes: `Practice Surah ${surah}, Ayah ${startAyah}-${endAyah}`,
          minimized: false, // Start in full mode
        };
      }
      
      // Load the specific surah for the assignment
      await firstValueFrom(this.loadSurah(surah));

      // Filter verses to only show assignment range
      this.verses = this.verses.filter(v => v.number >= startAyah && v.number <= endAyah);

      // After content is loaded, scroll to the verse and highlight range
      // Use a longer delay to ensure DOM is fully rendered
      setTimeout(() => {
        this.scrollToVerse(startAyah);
        this.highlightAyahRange(startAyah, endAyah);
        
        // Queue up audio for the verse range (but don't auto-play)
        this.queueAyahRangeAudio(surah, startAyah, endAyah);
      }, 500);

    } catch (error) {
      console.error('Error initializing assignment mode:', error);
      this.toastService.showError('Failed to load assignment. Please try again.');
    } finally {
      this.isLoading = false;
      this.changeDetector.markForCheck();
    }
  }

  /**
   * Mark the current assignment as practiced
   */
  public onMarkPracticed(): void {
    if (!this.assignmentId || !this.surahNumber) return;

    const startAyah = Number(this.route.snapshot.queryParams['start'] ?? 1);
    const endAyah = Number(this.route.snapshot.queryParams['end'] ?? startAyah);

    // Mark each ayah in the range as practiced
    for (let ayah = startAyah; ayah <= endAyah; ayah++) {
      const ayahKey = `${this.surahNumber}:${ayah}`;
      this.progressService.recordProgress(this.assignmentId, ayahKey).catch((err: any) => {
        console.error(`Error marking ${ayahKey} as practiced:`, err);
      });
    }

    this.toastService.success('✓ Marked as practiced!');
  }

  /**
   * Submit the current assignment
   */
  public async onSubmitAssignment(): Promise<void> {
    if (!this.assignmentId) {
      this.toastService.showError('No assignment ID found.');
      return;
    }

    try {
      let practiceData: any = null;
      let audioBlobPath: string | undefined;

      // Get practice progress data
      if (this.assignmentStartAyah && this.assignmentEndAyah) {
        const progress = await this.progressService.getAggregatedProgress(this.assignmentId);
        if (progress) {
          // Calculate total verses in assignment
          const totalVerses = this.assignmentEndAyah - this.assignmentStartAyah + 1;
          practiceData = {
            ...progress,
            totalVerses,
            completionPercentage: (progress.versesCompleted / totalVerses) * 100,
          };
        }
      }

      // Upload audio recording if exists
      if (this.recordedAudioBlob) {
        this.toastService.showInfo('Uploading audio recording...');
        const user = await this.authService.getCurrentUser();
        if (user) {
          audioBlobPath = await this.audioUploadService.uploadRecording(
            this.recordedAudioBlob,
            this.assignmentId,
            user.uid
          );
        }
      }

      // Submit with practice data and audio path
      await this.submissionService.submitAssignment(
        this.assignmentId,
        practiceData,
        audioBlobPath
      );
      
      this.toastService.success('✓ Assignment submitted successfully!');
      
      // Clean up
      this.recordedAudioBlob = null;
      this.recordedAudioUrl = null;
      
      // Clear saved recording from localStorage
      if (this.assignmentId) {
        this.clearSavedRecording(this.assignmentId);
      }
      
      this.homeworkBar.visible = false;
      this.changeDetector.markForCheck();
      
      // Navigate back to assignments page
      setTimeout(() => {
        this.router.navigate(['/s/assignments']);
      }, 1500);
      
    } catch (error: any) {
      console.error('Error submitting assignment:', error);
      this.toastService.showError(error.message || 'Failed to submit assignment.');
    }
  }

  /**
   * Start audio recording
   */
  public async startRecording(): Promise<void> {
    try {
      await this.audioRecordingService.startRecording();
      this.isRecording = true;
      this.recordingDuration = 0;
      
      // Start timer
      this.recordingTimer = setInterval(() => {
        this.recordingDuration = this.audioRecordingService.getRecordingDuration();
        this.changeDetector.markForCheck();
      }, 1000);
      
      this.toastService.success('🎤 Recording started');
      this.changeDetector.markForCheck();
    } catch (error: any) {
      console.error('Error starting recording:', error);
      this.toastService.showError(error.message || 'Failed to start recording');
    }
  }

  /**
   * Stop audio recording
   */
  public async stopRecording(): Promise<void> {
    try {
      const audioBlob = await this.audioRecordingService.stopRecording();
      this.isRecording = false;
      
      // Stop timer
      if (this.recordingTimer) {
        clearInterval(this.recordingTimer);
        this.recordingTimer = null;
      }
      
      // Store the recording
      this.recordedAudioBlob = audioBlob;
      this.recordedAudioUrl = URL.createObjectURL(audioBlob);
      
      // Save to localStorage for persistence
      if (this.assignmentId) {
        await this.saveRecording(this.assignmentId, audioBlob);
      }
      
      this.toastService.success(`✓ Recording saved (${this.recordingDuration}s)`);
      this.changeDetector.markForCheck();
    } catch (error: any) {
      console.error('Error stopping recording:', error);
      this.toastService.showError(error.message || 'Failed to stop recording');
    }
  }

  /**
   * Play recorded audio
   */
  public playRecordedAudio(): void {
    if (!this.recordedAudioUrl) {
      this.toastService.showError('No recording available');
      return;
    }

    // Stop any existing playback
    if (this.recordingAudioElement) {
      this.recordingAudioElement.pause();
      this.recordingAudioElement = null;
    }

    // Create and play new audio element
    this.recordingAudioElement = new Audio(this.recordedAudioUrl);
    this.recordingAudioElement.play().catch((error) => {
      console.error('Error playing recording:', error);
      this.toastService.showError('Failed to play recording');
    });

    this.recordingAudioElement.addEventListener('ended', () => {
      this.recordingAudioElement = null;
    });
  }

  /**
   * Re-record (delete current recording and start new one)
   */
  public async reRecord(): Promise<void> {
    // Clean up old recording
    if (this.recordedAudioUrl) {
      URL.revokeObjectURL(this.recordedAudioUrl);
    }
    if (this.recordingAudioElement) {
      this.recordingAudioElement.pause();
      this.recordingAudioElement = null;
    }
    
    this.recordedAudioBlob = null;
    this.recordedAudioUrl = null;
    
    // Clear from localStorage
    if (this.assignmentId) {
      this.clearSavedRecording(this.assignmentId);
    }
    
    this.changeDetector.markForCheck();
    
    // Start new recording
    await this.startRecording();
  }

  /**
   * Discard the current recording without starting a new one
   */
  public discardRecording(): void {
    // Clean up old recording
    if (this.recordedAudioUrl) {
      URL.revokeObjectURL(this.recordedAudioUrl);
    }
    if (this.recordingAudioElement) {
      this.recordingAudioElement.pause();
      this.recordingAudioElement = null;
    }
    
    this.recordedAudioBlob = null;
    this.recordedAudioUrl = null;
    
    // Clear from localStorage
    if (this.assignmentId) {
      this.clearSavedRecording(this.assignmentId);
    }
    
    this.changeDetector.markForCheck();
  }

  /**
   * Save recording to localStorage for persistence across page reloads
   */
  private async saveRecording(assignmentId: string, audioBlob: Blob): Promise<void> {
    try {
      // Convert blob to base64
      const reader = new FileReader();
      const base64Promise = new Promise<string>((resolve, reject) => {
        reader.onloadend = () => resolve(reader.result as string);
        reader.onerror = reject;
        reader.readAsDataURL(audioBlob);
      });
      
      const base64Audio = await base64Promise;
      
      // Save to localStorage with assignment ID as key
      const recordingData = {
        audio: base64Audio,
        duration: this.recordingDuration,
        timestamp: Date.now(),
      };
      
      localStorage.setItem(`recording_${assignmentId}`, JSON.stringify(recordingData));
    } catch (error) {
      console.error('Error saving recording to localStorage:', error);
      // Non-critical error, don't throw
    }
  }

  /**
   * Restore recording from localStorage
   */
  private async restoreRecording(): Promise<void> {
    if (!this.assignmentId) return;
    
    try {
      const savedData = localStorage.getItem(`recording_${this.assignmentId}`);
      if (!savedData) return;
      
      const recordingData = JSON.parse(savedData);
      
      // Check if recording is not too old (e.g., 24 hours)
      const maxAge = 24 * 60 * 60 * 1000; // 24 hours in milliseconds
      if (Date.now() - recordingData.timestamp > maxAge) {
        this.clearSavedRecording(this.assignmentId);
        return;
      }
      
      // Convert base64 back to blob
      const response = await fetch(recordingData.audio);
      const blob = await response.blob();
      
      // Restore recording state
      this.recordedAudioBlob = blob;
      this.recordedAudioUrl = URL.createObjectURL(blob);
      this.recordingDuration = recordingData.duration || 0;
      
      this.changeDetector.markForCheck();
      this.toastService.showInfo('📼 Previous recording restored');
    } catch (error) {
      console.error('Error restoring recording:', error);
      // Clear corrupted data
      if (this.assignmentId) {
        this.clearSavedRecording(this.assignmentId);
      }
    }
  }

  /**
   * Clear saved recording from localStorage
   */
  private clearSavedRecording(assignmentId: string): void {
    localStorage.removeItem(`recording_${assignmentId}`);
  }

  // Re-add the toggle method for the controls
  public toggleMainControlsView(source: 'bubble' | 'minimizeButton' | 'backdrop' | 'internalPopupMinimize' = 'minimizeButton'): void {
    if (source === 'bubble') {
      this.isPopupOpen = true;
    } else if (source === 'minimizeButton') {
      if (!this.isMobile) {
        this.isMainControlsMinimized = true;
        this.isPopupOpen = false;
      }
    } else if (source === 'internalPopupMinimize' || source === 'backdrop') {
      this.isPopupOpen = false;
    }
    this.changeDetector.markForCheck();
  }
  
  
  /**
   * TrackBy function for word ngFor to improve performance
   */
  trackByWord(index: number, word: any): any {
    return `${word.page_number}_${word.position}_${index}`;
  }
  
  /**
   * Get the font family for a word using QCF V4 page-based fonts
   * Returns the loaded font or fallback font
   */
  getWordFontFamily(word: any): string {
    // If we have a page number and the font is loaded, use QCF V4
    if (word.page_number && this.fontLoader.isFontLoaded(word.page_number)) {
      return this.fontLoader.getFontFamily(word.page_number);
    }
    
    // Fallback to standard Arabic fonts
    return this.fontLoader.getFallbackFont();
  }
  
  /**
   * Shows a word's translation on tap.
   * Touch devices only: Material's tooltip is switched off there because its long-press
   * gesture sets touch-action: none on every word, which blocks scrolling over the verse text.
   */
  onWordTap(word: any, event: Event): void {
    if (!this.isHoverlessDevice) return;

    const element = event.currentTarget as HTMLElement;
    const translation = (word.translation || '').trim();

    if (!translation || this.tappedWordElement === element) {
      this.dismissWordPopover();
      return;
    }

    event.stopPropagation();

    const rect = element.getBoundingClientRect();
    this.tappedWordElement = element;
    this.tappedWordRect = rect;
    this.wordPopover = {
      translation,
      left: rect.left + rect.width / 2,
      top: rect.top,
      arrowLeft: null,
      below: false
    };
    this.changeDetector.markForCheck();

    setTimeout(() => this.placeWordPopover());
  }

  @HostListener('document:click')
  dismissWordPopover(): void {
    if (!this.wordPopover) return;

    this.wordPopover = null;
    this.tappedWordElement = null;
    this.tappedWordRect = null;
    this.changeDetector.markForCheck();
  }

  /**
   * Nudges the popover away from the viewport edges once its size is known,
   * keeping the arrow pointing at the tapped word.
   */
  private placeWordPopover(): void {
    const element = this.wordPopoverRef?.nativeElement;
    const rect = this.tappedWordRect;
    if (!element || !rect || !this.wordPopover) return;

    const margin = 12;
    const halfWidth = element.offsetWidth / 2;
    const wordCenter = rect.left + rect.width / 2;
    const left = Math.min(
      Math.max(wordCenter, margin + halfWidth),
      Math.max(window.innerWidth - margin - halfWidth, margin + halfWidth)
    );
    // 64px clears the fixed app header, which the popover would otherwise sit behind.
    const below = rect.top - element.offsetHeight - margin < 64;

    this.wordPopover = {
      ...this.wordPopover,
      left,
      top: below ? rect.bottom : rect.top,
      arrowLeft: wordCenter - (left - halfWidth),
      below
    };
    this.changeDetector.markForCheck();
  }

  /**
   * Get the text to display for a word
   * Uses QCF V4 glyph codes when font is loaded, otherwise uses fallback text
   */
  getWordText(word: any): string {
    // If we have the font loaded and code_v2, use the glyph code (has built-in tajweed colors)
    if (word.page_number && this.fontLoader.isFontLoaded(word.page_number) && word.code_v2) {
      return word.code_v2; // Special glyph code for QCF V4 font
    }
    
    // Fallback to text_qpc_hafs or text_uthmani
    return word.text_qpc_hafs || word.text_uthmani || word.text;
  }
  
  /**
   * Get unique page numbers from current verses for font preloading
   */
  private getUniquePageNumbers(): number[] {
    if (!this.verses || this.verses.length === 0) return [];
    
    const pageNumbers = new Set<number>();
    this.verses.forEach(verse => {
      verse.words?.forEach(word => {
        if (word.page_number) {
          pageNumbers.add(word.page_number);
        }
      });
    });
    
    return Array.from(pageNumbers).sort((a, b) => a - b);
  }
  
  /**
   * Preload QCF V4 fonts for the current surah pages
   * Loads first page immediately, rest in background
   */
  private async preloadTajweedFonts(): Promise<void> {
    const pageNumbers = this.getUniquePageNumbers();
    
    if (pageNumbers.length === 0) {
      console.warn('⚠ No page numbers found for font loading');
      return;
    }
    
    try {
      const theme = this.isDarkMode ? 'dark' : 'light';
      await this.fontLoader.preloadPages(pageNumbers, theme);
      this.changeDetector.detectChanges(); // Trigger re-render with fonts
    } catch (error) {
      console.error('✗ Error loading QCF V4 fonts:', error);
    }
  }
}

