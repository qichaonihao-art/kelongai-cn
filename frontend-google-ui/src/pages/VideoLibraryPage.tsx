import VideoLibraryThumbnail from '../components/VideoLibraryThumbnail';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Check, CheckCheck, CheckCircle2, ChevronLeft, ChevronRight, Download, Film, Folder, FolderCog, FolderInput, FolderOpen, FolderPlus, Loader2, Pause, Pencil, Play, Plus, RefreshCw, RotateCw, Square, Tag, Trash2, Upload, Video, X } from 'lucide-react';
import { cn } from '@/src/lib/utils';
import { type ModuleId } from '@/src/components/ModuleQuickNav';
import ModuleTopBar from '@/src/components/ModuleTopBar';
import './video-library.css';
import {
  createVideoLibraryCategory,
  deleteVideoLibraryCategory,
  renameVideoLibraryCategory,
  deleteVideoLibrarySelection,
  createVideoLibraryFolder,
  deleteVideoLibraryFolder,
  getVideoLibraryCategories,
  renameVideoLibraryFolder,
  formatVideoLibrarySize,
  formatVideoLibraryTime,
  calculateVideoLibraryUnread,
  getVideoLibrary,
  getVideoLibraryView,
  getVideoLibrarySummary,
  markVideoLibraryItemsRead,
  renameVideoLibraryReadFolder,
  retryVideoEnhancement,
  sortVideoLibraryFoldersByCount,
  setVideoLibraryShotRole,
  startVideoEnhancement,
  updateVideoLibraryItem,
  uploadVideoLibraryVideo,
  type VideoLibraryItem,
} from '@/src/lib/videoLibrary';
import {
  chooseVideoLibraryLocalFolder,
  downloadVideoLibraryItemLocally,
  ensureVideoLibraryLocalFolderPermission,
  getVideoLibraryLocalFolderBinding,
  loadVideoLibraryLocalIndex,
  reconcileVideoLibraryLocalIndex,
  supportsVideoLibraryLocalDownload,
  isVideoLibraryDestinationCurrent,
  type VideoLibraryDirectoryHandle,
} from '@/src/lib/videoLibraryLocal';

import { cacheVideoLibraryView, getVideoLibraryCacheRevision, readCachedVideoLibraryView, videoLibraryViewKey, type VideoLibraryView } from '@/src/lib/videoLibraryViewCache';
import { startVideoLibraryBrowserDownload } from '@/src/lib/videoLibraryDownload';
import {
  ALL_CATEGORY_ID,
  OTHER_CATEGORY_ID,
  classifyVideoLibraryFolder,
  filterVideoLibraryFoldersByCategory,
  mergeVideoLibraryCategories,
  type VideoLibraryCategory,
} from '@/src/lib/videoLibraryCategories';

interface VideoLibraryPageProps {
  onBack: () => void;
  onNavigate: (page: ModuleId) => void;
}

interface UploadProgress {
  total: number;
  completed: number;
  uploaded: number;
  duplicates: number;
  failed: number;
  active: { name: string; stage: string; percent: number }[];
  percent: number;
  speed: number;
  remaining: number;
  errors: string[];
}

interface LocalDownloadProgress {
  folderName: string;
  status: 'running' | 'paused' | 'stopped' | 'completed';
  total: number;
  completed: number;
  downloaded: number;
  duplicates: number;
  failed: number;
  currentName: string;
  errors: string[];
}

const DEFAULT_FOLDER = '通用素材';
const VIDEO_FILE_EXTENSION_PATTERN = /\.(mp4|m4v|mov|webm|avi|mkv)$/i;
const FINISHED_VIDEO_ENHANCEMENT_STATUSES = new Set(['completed', 'skipped']);

function isVideoWaitingForEnhancement(item: VideoLibraryItem) {
  if (item.variant === 'enhanced') return false;
  const enhancementStatus = String(item.enhancement?.status || '').toLowerCase();
  if (enhancementStatus) return !FINISHED_VIDEO_ENHANCEMENT_STATUSES.has(enhancementStatus);
  const shortEdge = Math.min(Number(item.width || 0), Number(item.height || 0));
  return shortEdge > 0 && shortEdge <= 512;
}

function confirmSingleUnenhancedDownload(item: VideoLibraryItem) {
  if (!isVideoWaitingForEnhancement(item)) return true;
  const status = String(item.enhancement?.status || '').toLowerCase();
  const stateText = status === 'failed'
    ? '画质增强尚未成功'
    : status
      ? '正在后台增强至1080P'
      : '尚未完成1080P画质增强';
  return window.confirm(`“${item.originalName}”${stateText}，现在下载的是未增强原版。\n\n建议等待1080P增强完成后再下载。确定仍要下载未增强版吗？`);
}

function confirmBatchUnenhancedDownload(items: VideoLibraryItem[]) {
  const waitingItems = items.filter(isVideoWaitingForEnhancement);
  if (!waitingItems.length) return true;
  const failedCount = waitingItems.filter((item) => item.enhancement?.status === 'failed').length;
  const processingCount = waitingItems.filter((item) => item.enhancement && item.enhancement.status !== 'failed').length;
  const notStartedCount = waitingItems.length - failedCount - processingCount;
  const detail = [
    processingCount ? `正在增强 ${processingCount} 个` : '',
    failedCount ? `增强失败 ${failedCount} 个` : '',
    notStartedCount ? `尚未增强 ${notStartedCount} 个` : '',
  ].filter(Boolean).join('、');
  return window.confirm(`本次待下载素材中有 ${waitingItems.length} 个480P视频尚未完成1080P增强（${detail}）。\n\n继续将下载这些视频的未增强原版。建议等待增强完成后再下载。\n\n确定仍要继续吗？`);
}

function getVideoDateKey(timestamp: number) {
  const date = new Date(timestamp * 1000);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function formatVideoDateLabel(timestamp: number) {
  const date = new Date(timestamp * 1000);
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  const key = getVideoDateKey(timestamp);
  const dateText = `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日`;
  if (key === getVideoDateKey(today.getTime() / 1000)) return `今天 · ${dateText}`;
  if (key === getVideoDateKey(yesterday.getTime() / 1000)) return `昨天 · ${dateText}`;
  return dateText;
}

function groupVideosByDate(items: VideoLibraryItem[]) {
  const groups = new Map<string, VideoLibraryItem[]>();
  items.forEach((item) => {
    const key = getVideoDateKey(item.createdAt);
    groups.set(key, [...(groups.get(key) || []), item]);
  });
  return Array.from(groups.entries()).map(([key, dateItems]) => ({
    key,
    label: formatVideoDateLabel(dateItems[0]?.createdAt || 0),
    items: dateItems,
  }));
}

export default function VideoLibraryPage({ onBack, onNavigate }: VideoLibraryPageProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const previewWarmupRef = useRef<{ id: number; video: HTMLVideoElement; mode: 'metadata' | 'auto' } | null>(null);
  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const previewAutoAdvanceTimerRef = useRef<number | null>(null);
  const localDownloadControlRef = useRef<'running' | 'paused' | 'stopped'>('running');
  const localDownloadAbortRef = useRef<AbortController | null>(null);
  const downloadBusyRef = useRef(false);
  const deleteBusyRef = useRef(false);
  const mountedRef = useRef(true);
  const retryDownloadRef = useRef<{ folder: string; ids: number[] }>({ folder: '', ids: [] });
  const [initialView] = useState(() => readCachedVideoLibraryView(videoLibraryViewKey()));
  const [items, setItems] = useState<VideoLibraryItem[]>(initialView?.items || []);
  const [folders, setFolders] = useState<string[]>(initialView?.folders || [DEFAULT_FOLDER]);
  const [overviewCounts, setOverviewCounts] = useState<Record<string, number>>(initialView?.counts || {});
  const [recentFolders, setRecentFolders] = useState(() => new Set(initialView?.recentFolders));
  const [loadedKey, setLoadedKey] = useState<string | null>(initialView ? videoLibraryViewKey() : null);
  const displayedKeyRef = useRef<string | null>(initialView ? videoLibraryViewKey() : null);
  const requestRef = useRef<{ id: number; controller: AbortController | null }>({ id: 0, controller: null });
  const summaryRequestRef = useRef<AbortController | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [selectedFolder, setSelectedFolder] = useState('');
  const [folderDraft, setFolderDraft] = useState(DEFAULT_FOLDER);
  const [newFolderDraft, setNewFolderDraft] = useState('');
  const [selectedItem, setSelectedItem] = useState<VideoLibraryItem | null>(null);
  const [autoAdvanceOnCheck, setAutoAdvanceOnCheck] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    try {
      const saved = window.localStorage.getItem('kelongai.videoLibraryAutoAdvance.v1');
      return saved === null ? true : saved === '1';
    } catch {
      return true;
    }
  });
  const [movingItem, setMovingItem] = useState<VideoLibraryItem | null>(null);
  const [moveTargetFolder, setMoveTargetFolder] = useState('');
  const [isMoving, setIsMoving] = useState(false);
  const [renamingId, setRenamingId] = useState<number | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [isUploadOpen, setIsUploadOpen] = useState(false);
  const [isFolderOpen, setIsFolderOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(!initialView);
  const [isUploading, setIsUploading] = useState(false);
  const [isDownloadBusy, setIsDownloadBusy] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deletingFolder, setDeletingFolder] = useState<string | null>(null);
  const [renamingFolder, setRenamingFolder] = useState<string | null>(null);
  const [renameFolderDraft, setRenameFolderDraft] = useState('');
  const [isRenamingFolder, setIsRenamingFolder] = useState(false);
  const [isChangingShotRole, setIsChangingShotRole] = useState(false);
  const [shotRoleView, setShotRoleView] = useState<'regular' | 'shot-one'>('regular');
  const [checkedVideoIds, setCheckedVideoIds] = useState<Set<number>>(new Set());
  const [retryingEnhancementId, setRetryingEnhancementId] = useState<number | null>(null);
  const [uploadProgress, setUploadProgress] = useState<UploadProgress | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [unreadVideoIds, setUnreadVideoIds] = useState<Set<number>>(() => new Set());
  const [folderUnreadCounts, setFolderUnreadCounts] = useState<Map<string, number>>(() => new Map());
  const [isMarkingAllRead, setIsMarkingAllRead] = useState(false);
  const [localFolderHandle, setLocalFolderHandle] = useState<VideoLibraryDirectoryHandle | null>(null);
  const [localFolderName, setLocalFolderName] = useState('');
  const [localFolderUpdatedAt, setLocalFolderUpdatedAt] = useState(0);
  const [isLocalBindingLoading, setIsLocalBindingLoading] = useState(false);
  const [localDownloadProgress, setLocalDownloadProgress] = useState<LocalDownloadProgress | null>(null);
  const [customCategories, setCustomCategories] = useState<VideoLibraryCategory[]>([]);
  const [isCategoriesLoaded, setIsCategoriesLoaded] = useState(false);
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>(() => {
    if (typeof window === 'undefined') return ALL_CATEGORY_ID;
    try {
      return window.localStorage.getItem('kelongai.videoLibrarySelectedCategory.v1') || ALL_CATEGORY_ID;
    } catch {
      return ALL_CATEGORY_ID;
    }
  });
  const [isCategoryModalOpen, setIsCategoryModalOpen] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [newCategoryKeywords, setNewCategoryKeywords] = useState('');
  const [categoryError, setCategoryError] = useState('');
  const [isSavingCategory, setIsSavingCategory] = useState(false);
  const [deletingCategoryId, setDeletingCategoryId] = useState<string | null>(null);
  const [renamingCategoryId, setRenamingCategoryId] = useState<string | null>(null);

  function applyUnreadSummary(summary: Awaited<ReturnType<typeof getVideoLibrarySummary>>) {
    const unread = calculateVideoLibraryUnread(summary);
    setUnreadVideoIds(unread.unreadIds);
    setFolderUnreadCounts(unread.byFolder);
    return unread;
  }

  async function refreshUnreadSummary() {
    summaryRequestRef.current?.abort();
    const controller = new AbortController();
    summaryRequestRef.current = controller;
    const revision = getVideoLibraryCacheRevision();
    try {
      const summary = await getVideoLibrarySummary(controller.signal);
      if (!controller.signal.aborted && mountedRef.current && revision === getVideoLibraryCacheRevision()) applyUnreadSummary(summary);
    } catch {
      // Unread reminders must never delay the visible library.
    }
  }

  async function refreshCategories() {
    try {
      const remoteCategories = await getVideoLibraryCategories();
      if (mountedRef.current) setCustomCategories(remoteCategories);
    } catch {
      // 类别同步失败时不阻塞素材库展示。
    } finally {
      if (mountedRef.current) setIsCategoriesLoaded(true);
    }
  }

  async function handleMarkAllRead() {
    if (isMarkingAllRead) return;
    setIsMarkingAllRead(true);
    setError('');
    try {
      // 使用全库摘要，不受当前文件夹、搜索词或镜头分类影响。
      const summary = await getVideoLibrarySummary();
      const unread = calculateVideoLibraryUnread(summary);
      markVideoLibraryItemsRead(summary.filter((item) => unread.unreadIds.has(item.id)));
      applyUnreadSummary(summary);
      setNotice(unread.total > 0 ? `已将全部 ${unread.total} 个未读视频标为已读。` : '所有视频都已是已读状态。');
    } catch (markError) {
      setError(markError instanceof Error ? markError.message : '标记全部已读失败，请重试。');
    } finally {
      setIsMarkingAllRead(false);
    }
  }

  function applyView(result: VideoLibraryView, key: string) {
    setItems(result.items);
    setFolders(result.folders);
    setOverviewCounts(result.counts);
    setRecentFolders(new Set(result.recentFolders));
    displayedKeyRef.current = key;
    setLoadedKey(key);
  }

  async function refresh(overrides?: { folder?: string }, background = false) {
    if (background && requestRef.current.controller) return;
    const folder = overrides?.folder ?? selectedFolder;
    const key = videoLibraryViewKey(folder, '');
    requestRef.current.controller?.abort();
    const controller = new AbortController();
    const id = requestRef.current.id + 1;
    requestRef.current = { id, controller };
    const revision = getVideoLibraryCacheRevision();
    // Keep current content during refresh; only restore cache when changing views.
    const cached = displayedKeyRef.current === key ? null : readCachedVideoLibraryView(key);
    if (cached) applyView(cached, key);
    setIsLoading(displayedKeyRef.current !== key);
    setIsRefreshing(true);
    if (!background) setError('');
    if (!background) {
      void refreshUnreadSummary();
      void refreshCategories();
    }
    try {
      const result = await getVideoLibraryView({ folder, query: '' }, controller.signal);
      if (controller.signal.aborted || requestRef.current.id !== id || !mountedRef.current) return;
      if (revision !== getVideoLibraryCacheRevision()) {
        requestRef.current.controller = null;
        return refresh({ folder }, background);
      }
      if (background) {
        const previousIds = new Set(items.map((item) => `${item.id}:${item.folderName}`));
        if (result.items.length !== items.length || result.items.some((item) => !previousIds.has(`${item.id}:${item.folderName}`))) {
          void refreshUnreadSummary();
        }
      }
      cacheVideoLibraryView(key, result, revision);
      applyView(result, key);
    } catch (loadError) {
      if (controller.signal.aborted || requestRef.current.id !== id || !mountedRef.current) return;
      setError(loadError instanceof Error ? loadError.message : '读取视频库失败');
    } finally {
      if (requestRef.current.id === id && mountedRef.current) {
        requestRef.current.controller = null;
        setIsLoading(false);
        setIsRefreshing(false);
      }
    }
  }

  useEffect(() => {
    void refresh({ folder: selectedFolder });
    return () => {
      requestRef.current.controller?.abort();
      summaryRequestRef.current?.abort();
    };
  }, [selectedFolder]);

  useEffect(() => {
    if (!items.some((item) => item.enhancement && !['completed', 'failed', 'skipped'].includes(item.enhancement.status))) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      // Do not download the whole-library unread summary on every task poll.
      void refresh({ folder: selectedFolder }, true);
    }, 10_000);
    return () => window.clearInterval(timer);
  }, [items, selectedFolder]);

  useEffect(() => {
    let cancelled = false;
    setIsLocalBindingLoading(true);
    void getVideoLibraryLocalFolderBinding()
      .then((binding) => {
        if (cancelled) return;
        setLocalFolderHandle(binding?.handle || null);
        setLocalFolderName(binding?.handle?.name || '');
        setLocalFolderUpdatedAt(binding?.updatedAt || 0);
      })
      .catch(() => {
        if (!cancelled) {
          setLocalFolderHandle(null);
          setLocalFolderName('');
        }
      })
      .finally(() => {
        if (!cancelled) setIsLocalBindingLoading(false);
      });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => { setCheckedVideoIds(new Set()); }, [selectedFolder]);

  useEffect(() => {
    setCheckedVideoIds((previous) => new Set([...previous].filter((id) => items.some((item) => item.id === id))));
  }, [items]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      localDownloadControlRef.current = 'stopped';
      localDownloadAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (!notice || notice.startsWith('正在')) return;
    const timer = window.setTimeout(() => setNotice(''), 2000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  useEffect(() => () => {
    if (previewAutoAdvanceTimerRef.current !== null) {
      window.clearTimeout(previewAutoAdvanceTimerRef.current);
    }
    const warmed = previewWarmupRef.current?.video;
    if (!warmed) return;
    warmed.removeAttribute('src');
    warmed.load();
  }, []);

  const groupedItems = useMemo(() => {
    const groups = new Map<string, VideoLibraryItem[]>();
    items.filter((item) => shotRoleView === 'shot-one' ? Number(item.shotRole) === 1 : Number(item.shotRole) !== 1).forEach((item) => {
      const list = groups.get(item.folderName) || [];
      list.push(item);
      groups.set(item.folderName, list);
    });
    return Array.from(groups.entries());
  }, [items, shotRoleView]);

  const previewItems = useMemo(
    () => groupedItems.flatMap(([, folderItems]) => groupVideosByDate(folderItems).flatMap((group) => group.items)),
    [groupedItems],
  );

  const selectedItemIndex = useMemo(
    () => (selectedItem ? previewItems.findIndex((item) => item.id === selectedItem.id) : -1),
    [previewItems, selectedItem],
  );
  const prevPreviewItem = selectedItemIndex > 0 ? previewItems[selectedItemIndex - 1] : null;
  const nextPreviewItem = selectedItemIndex >= 0 && selectedItemIndex < previewItems.length - 1
    ? previewItems[selectedItemIndex + 1]
    : null;

  useEffect(() => {
    if (!selectedItem || !nextPreviewItem) return;
    warmVideoPreview(nextPreviewItem, 'auto');
  }, [selectedItem?.id, nextPreviewItem?.id]);

  function toggleAutoAdvanceOnCheck() {
    setAutoAdvanceOnCheck((previous) => {
      const next = !previous;
      try {
        window.localStorage.setItem('kelongai.videoLibraryAutoAdvance.v1', next ? '1' : '0');
      } catch {
        // Ignore storage write errors.
      }
      return next;
    });
  }

  function handleToggleCheckInPreview(item: VideoLibraryItem) {
    const willCheck = !checkedVideoIds.has(item.id);
    setCheckedVideoIds((previous) => {
      const next = new Set(previous);
      if (willCheck) next.add(item.id);
      else next.delete(item.id);
      return next;
    });
    if (previewAutoAdvanceTimerRef.current !== null) {
      window.clearTimeout(previewAutoAdvanceTimerRef.current);
      previewAutoAdvanceTimerRef.current = null;
    }
    if (willCheck && autoAdvanceOnCheck && nextPreviewItem) {
      const target = nextPreviewItem;
      previewAutoAdvanceTimerRef.current = window.setTimeout(() => {
        previewAutoAdvanceTimerRef.current = null;
        openVideoPreview(target);
      }, 140);
    }
  }

  const folderCounts = useMemo(() => {
    if (!selectedFolder) return new Map(Object.entries(overviewCounts));
    const counts = new Map<string, number>();
    items.forEach((item) => counts.set(item.folderName, (counts.get(item.folderName) || 0) + 1));
    return counts;
  }, [items, selectedFolder, overviewCounts]);

  const sortedFolders = useMemo(
    () => sortVideoLibraryFoldersByCount(folders, folderCounts),
    [folders, folderCounts],
  );

  const categories = useMemo(
    () => mergeVideoLibraryCategories(customCategories),
    [customCategories],
  );

  const folderCategoryMap = useMemo(() => {
    const map = new Map<string, VideoLibraryCategory | null>();
    sortedFolders.forEach((folder) => {
      map.set(folder, classifyVideoLibraryFolder(folder, categories));
    });
    return map;
  }, [sortedFolders, categories]);

  const categoryStats = useMemo(() => {
    const counts = new Map<string, number>();
    const unreadCounts = new Map<string, number>();
    let otherCount = 0;
    let otherUnread = 0;
    let totalUnread = 0;
    sortedFolders.forEach((folder) => {
      const unread = folderUnreadCounts.get(folder) || 0;
      totalUnread += unread;
      const category = folderCategoryMap.get(folder);
      if (category) {
        counts.set(category.id, (counts.get(category.id) || 0) + 1);
        unreadCounts.set(category.id, (unreadCounts.get(category.id) || 0) + unread);
      } else {
        otherCount += 1;
        otherUnread += unread;
      }
    });
    return { counts, unreadCounts, otherCount, otherUnread, totalUnread };
  }, [sortedFolders, folderCategoryMap, folderUnreadCounts]);

  const isFolderHome = !selectedFolder;
  const isCurrentViewLoaded = loadedKey === videoLibraryViewKey(selectedFolder, '');

  const visibleFolders = useMemo(
    () => filterVideoLibraryFoldersByCategory(sortedFolders, selectedCategoryId, categories),
    [sortedFolders, selectedCategoryId, categories],
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem('kelongai.videoLibrarySelectedCategory.v1', selectedCategoryId);
    } catch {
      // 浏览器禁用本地存储时不影响正常切换。
    }
  }, [selectedCategoryId]);

  useEffect(() => {
    if (selectedCategoryId === ALL_CATEGORY_ID) return;
    if (selectedCategoryId === OTHER_CATEGORY_ID) {
      if (isCurrentViewLoaded && isCategoriesLoaded && categoryStats.otherCount === 0) {
        setSelectedCategoryId(ALL_CATEGORY_ID);
      }
      return;
    }
    if (isCategoriesLoaded && !categories.some((item) => item.id === selectedCategoryId)) {
      setSelectedCategoryId(ALL_CATEGORY_ID);
    }
  }, [selectedCategoryId, categories, categoryStats.otherCount, isCategoriesLoaded, isCurrentViewLoaded]);

  function categoryBadgeTone(categoryId: string) {
    if (categoryId === 'ornament') return 'border-amber-200/80 bg-amber-50/90 text-amber-700';
    if (categoryId === 'sticker') return 'border-emerald-200/80 bg-emerald-50/90 text-emerald-700';
    if (categoryId === 'hanging') return 'border-sky-200/80 bg-sky-50/90 text-sky-700';
    return 'border-violet-200/80 bg-violet-50/90 text-violet-700';
  }

  function categoryActiveStyle(categoryId: string) {
    if (categoryId === 'ornament') return 'border-transparent bg-gradient-to-r from-amber-500 to-orange-500 text-white shadow-md shadow-amber-500/25';
    if (categoryId === 'sticker') return 'border-transparent bg-gradient-to-r from-emerald-500 to-teal-500 text-white shadow-md shadow-emerald-500/25';
    if (categoryId === 'hanging') return 'border-transparent bg-gradient-to-r from-sky-500 to-blue-600 text-white shadow-md shadow-sky-500/25';
    if (categoryId === ALL_CATEGORY_ID) return 'vl-cat-all-active border-transparent bg-slate-900 text-white shadow-md shadow-slate-900/20';
    if (categoryId === OTHER_CATEGORY_ID) return 'border-transparent bg-slate-700 text-white shadow-md shadow-slate-700/20';
    return 'border-transparent bg-gradient-to-r from-violet-500 to-purple-600 text-white shadow-md shadow-violet-500/25';
  }

  function categoryDotColor(categoryId: string) {
    if (categoryId === 'ornament') return 'bg-amber-500';
    if (categoryId === 'sticker') return 'bg-emerald-500';
    if (categoryId === 'hanging') return 'bg-sky-500';
    if (categoryId === ALL_CATEGORY_ID) return 'bg-slate-800';
    if (categoryId === OTHER_CATEGORY_ID) return 'bg-slate-400';
    return 'bg-violet-500';
  }

  async function handleAddCategory() {
    if (isSavingCategory) return;
    const name = newCategoryName.trim();
    if (!name) {
      setCategoryError('请输入类别名称');
      return;
    }
    if (categories.some((item) => item.name === name)) {
      setCategoryError(`类别“${name}”已存在`);
      return;
    }
    setIsSavingCategory(true);
    setCategoryError('');
    try {
      const created = await createVideoLibraryCategory(name, newCategoryKeywords);
      if (!mountedRef.current) return;
      setCustomCategories((previous) => [...previous.filter((item) => item.id !== created.id), created]);
      setNewCategoryName('');
      setNewCategoryKeywords('');
      setSelectedCategoryId(created.id);
      setNotice(`已新增类别“${created.name}”，所有设备都会同步`);
    } catch (addError) {
      if (mountedRef.current) setCategoryError(addError instanceof Error ? addError.message : '新增类别失败');
    } finally {
      if (mountedRef.current) setIsSavingCategory(false);
    }
  }

  async function handleRenameCategory(category: VideoLibraryCategory) {
    if (category.builtIn || renamingCategoryId || deletingCategoryId) return;
    const raw = window.prompt(`重命名类别「${category.name}」：`, category.name);
    if (raw === null) return;
    const nextName = raw.trim().slice(0, 30);
    if (!nextName || nextName === category.name) return;
    setRenamingCategoryId(category.id);
    setCategoryError('');
    try {
      const updated = await renameVideoLibraryCategory(category.id, nextName);
      if (!mountedRef.current) return;
      setCustomCategories((previous) => previous.map((item) => (item.id === category.id ? updated : item)));
      setNotice(`已将类别「${category.name}」改名为「${updated.name}」，所有设备都会同步`);
    } catch (renameError) {
      if (mountedRef.current) setCategoryError(renameError instanceof Error ? renameError.message : '重命名类别失败');
    } finally {
      if (mountedRef.current) setRenamingCategoryId(null);
    }
  }

  async function handleDeleteCategory(category: VideoLibraryCategory) {
    if (category.builtIn || deletingCategoryId) return;
    setDeletingCategoryId(category.id);
    setCategoryError('');
    try {
      await deleteVideoLibraryCategory(category.id);
      if (!mountedRef.current) return;
      setCustomCategories((previous) => previous.filter((item) => item.id !== category.id));
      if (selectedCategoryId === category.id) setSelectedCategoryId(ALL_CATEGORY_ID);
      setNotice(`已删除自定义类别“${category.name}”，所有设备都会同步`);
    } catch (deleteError) {
      if (mountedRef.current) setCategoryError(deleteError instanceof Error ? deleteError.message : '删除类别失败');
    } finally {
      if (mountedRef.current) setDeletingCategoryId(null);
    }
  }

  const activeCategoryLabel = selectedCategoryId === OTHER_CATEGORY_ID
    ? '其他'
    : categories.find((item) => item.id === selectedCategoryId)?.name || '全部';
  const folderHomeContent = visibleFolders.length === 0 ? (
    <div className="rounded-2xl border border-dashed border-slate-300 bg-white/80 py-16 text-center">
      <Tag className="mx-auto size-9 text-slate-300" />
      <h2 className="mt-3 text-base font-black text-slate-700">“{activeCategoryLabel}”分类下还没有款式文件夹</h2>
      <p className="mt-1 text-xs font-semibold text-slate-400">文件夹名称包含“{activeCategoryLabel}”等关键词时会自动归类到这里</p>
      <div className="mt-5 flex items-center justify-center gap-2">
        <button type="button" onClick={() => setSelectedCategoryId(ALL_CATEGORY_ID)} className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-black text-slate-600 hover:bg-slate-50">
          查看全部
        </button>
        <button type="button" onClick={() => { setError(''); setNewFolderDraft(selectedCategoryId !== ALL_CATEGORY_ID && selectedCategoryId !== OTHER_CATEGORY_ID ? activeCategoryLabel : ''); setIsFolderOpen(true); }} className="vl-primary-btn inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-black text-white hover:bg-slate-800">
          <Plus className="size-3.5" />新建文件夹
        </button>
      </div>
    </div>
  ) : (
    <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
      {visibleFolders.map((folder) => {
        const folderCount = folderCounts.get(folder) || 0;
        return (
        <div key={folder} data-recent={recentFolders.has(folder) ? 'true' : undefined} className="vl-folder-card group relative flex aspect-[1.35] flex-col items-center justify-center rounded-2xl border border-slate-200 bg-white p-4 text-center shadow-sm transition-all hover:-translate-y-0.5 hover:border-sky-300 hover:shadow-md">
          {(folderUnreadCounts.get(folder) || 0) > 0 && (
            <span className="absolute right-3 top-3 flex min-w-6 h-6 items-center justify-center rounded-full bg-red-500 px-1.5 text-[10px] font-black text-white shadow-sm">
              {(folderUnreadCounts.get(folder) || 0) > 99 ? '99+' : folderUnreadCounts.get(folder)}
            </span>
          )}
          <button type="button" onClick={() => setSelectedFolder(folder)} className="flex h-full w-full flex-col items-center justify-center rounded-xl" aria-label={`打开${folder}文件夹`}>
            {recentFolders.has(folder)
              ? <Folder className="size-11 fill-current text-emerald-600 transition-colors group-hover:text-emerald-700" />
              : <FolderOpen className="size-11 text-sky-400 transition-colors group-hover:text-sky-500" />}
            <span className="mt-3 max-w-full truncate text-sm font-black text-slate-700">{folder}</span>
            <span className="mt-1 text-[11px] font-bold text-slate-400">{folderCount} 个视频</span>
            {recentFolders.has(folder) && <span className="mt-1 text-[11px] font-bold text-emerald-700">近 7 天有新增</span>}
          </button>
          {folder !== DEFAULT_FOLDER && (
            <button type="button" onClick={() => startRenameFolder(folder)} disabled={deletingFolder !== null || isDeleting || isDownloadBusy || isRenamingFolder} className="pointer-events-none absolute bottom-2 left-2 inline-flex size-7 items-center justify-center rounded-lg text-slate-400 opacity-0 transition-opacity group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100 hover:bg-sky-50 hover:text-sky-600 disabled:cursor-not-allowed disabled:opacity-50" title={`重命名文件夹“${folder}”`} aria-label={`重命名${folder}文件夹`}>
              <Pencil className="size-4" />
            </button>
          )}
          {folder !== DEFAULT_FOLDER && (
            <button type="button" onClick={() => void handleDeleteFolder(folder)} disabled={deletingFolder !== null || isDeleting || isDownloadBusy} className={cn('pointer-events-none absolute bottom-2 right-2 inline-flex size-7 items-center justify-center rounded-lg text-slate-400 opacity-0 transition-opacity group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100 hover:bg-red-50 hover:text-red-600 disabled:cursor-wait disabled:opacity-50', deletingFolder === folder && 'pointer-events-auto opacity-100')} title={`删除文件夹“${folder}”（仅限空文件夹）`} aria-label={`删除${folder}文件夹`}>
              {deletingFolder === folder ? <Loader2 className="size-4 animate-spin" /> : <Trash2 className="size-4" />}
            </button>
          )}
        </div>
        );
      })}
    </div>
  );

  function openUpload(folder = selectedFolder || DEFAULT_FOLDER) {
    setFolderDraft(folder || DEFAULT_FOLDER);
    setError('');
    setUploadProgress(null);
    setIsUploadOpen(true);
  }

  function handleFilePick() {
    inputRef.current?.click();
  }

  async function handleUpload(event: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files || []);
    event.target.value = '';
    if (!files.length) return;

    const validFiles = files.filter((file) => file.type.startsWith('video/') || VIDEO_FILE_EXTENSION_PATTERN.test(file.name));
    const invalidFiles = files.filter((file) => !validFiles.includes(file));
    if (!validFiles.length) {
      setError('请选择视频文件');
      return;
    }

    setIsUploading(true);
    setError('');
    setNotice('');
    let progress: UploadProgress = {
      total: files.length,
      completed: invalidFiles.length,
      uploaded: 0,
      duplicates: 0,
      failed: invalidFiles.length,
      active: [], percent: 0, speed: 0, remaining: 0,
      errors: [
        ...invalidFiles.map((file) => `${file.name}：不是支持的视频格式`),
      ],
    };
    const active = new Map<number, { loaded: number; stage: string }>();
    const total = validFiles.reduce((sum, file) => sum + file.size, 0);
    let cursor = 0, settled = 0, transferred = 0, limit = 3;
    const samples = [{ time: performance.now(), bytes: 0 }];
    function render() {
      const time = performance.now();
      samples.push({ time, bytes: transferred });
      while (samples.length > 2 && samples[1].time < time - 4000) samples.shift();
      const elapsed = time - samples[0].time;
      const speed = elapsed < 500 ? 0 : (transferred - samples[0].bytes) * 1000 / elapsed;
      let loaded = settled;
      const rows = Array.from(active, ([i, state]) => {
        loaded += state.loaded;
        const file = validFiles[i];
        return { name: file.name, stage: state.stage, percent: Math.floor(state.loaded * 100 / (file.size || 1)) };
      });
      setUploadProgress({ ...progress, active: rows, speed,
        percent: progress.completed === progress.total ? 100 : Math.min(99, Math.floor(loaded * 100 / (total || 1))),
        remaining: speed ? Math.ceil((total - loaded) / speed) : 0 });
    }
    async function worker(slot: number) {
      while (cursor < validFiles.length && slot < limit) {
        const index = cursor++;
        const file = validFiles[index];
        active.set(index, { loaded: 0, stage: '准备上传' });
        render();
        try {
          const result = await uploadVideoLibraryVideo(file, folderDraft, (loaded, stage) => {
            if (stage === '等待重试') limit = Math.max(1, limit - 1);
            transferred += Math.max(0, loaded - (active.get(index)?.loaded || 0));
            active.set(index, { loaded, stage });
          });
          if (result.duplicate) progress.duplicates++;
          else progress.uploaded++;
          markVideoLibraryItemsRead([result.item]);
        } catch (error) {
          progress.failed++;
          progress.errors = [...progress.errors, file.name + ' · ' + (error instanceof Error ? error.message : '上传失败')];
        } finally {
          active.delete(index);
          settled += file.size;
          progress.completed++;
          render();
        }
      }
    }
    const timer = window.setInterval(render, 250);
    try {
      await Promise.all([worker(0), worker(1), worker(2)]);
    } finally {
      window.clearInterval(timer);
    }
    setIsUploading(false);
    setSelectedFolder(folderDraft);
    await refresh({ folder: folderDraft });
    setNotice(`批量上传完成：成功 ${progress.uploaded} 个，已存在 ${progress.duplicates} 个，失败 ${progress.failed} 个`);
  }

  async function handleCreateFolder() {
    if (!newFolderDraft.trim()) {
      setError('请输入文件夹名称');
      return;
    }
    try {
      const folder = await createVideoLibraryFolder(newFolderDraft.trim());
      setFolders((previous) => Array.from(new Set([...previous, folder])));
      setSelectedFolder(folder);
      setNewFolderDraft('');
      setIsFolderOpen(false);
      setNotice(`文件夹“${folder}”已创建`);
    } catch (folderError) {
      setError(folderError instanceof Error ? folderError.message : '新建文件夹失败');
    }
  }

  async function handleDeleteFolder(folder: string) {
    if (folder === DEFAULT_FOLDER || deleteBusyRef.current || downloadBusyRef.current || isUploading || isMoving) return;
    if ((folderCounts.get(folder) || 0) > 0) {
      setError(`“${folder}”里还有视频，请先移动或删除视频，再删除文件夹。`);
      return;
    }
    if (!window.confirm(`确定删除空文件夹“${folder}”吗？\n\n只删除素材库里的文件夹分类，不会删除电脑已下载的文件。删除后所有设备都会同步。`)) return;
    deleteBusyRef.current = true;
    setDeletingFolder(folder);
    setError('');
    setNotice('');
    try {
      await deleteVideoLibraryFolder(folder);
      if (!mountedRef.current) return;
      setFolders((previous) => previous.filter((name) => name !== folder));
      setNotice(`空文件夹“${folder}”已删除`);
    } catch (folderError) {
      if (mountedRef.current) setError(folderError instanceof Error ? folderError.message : '删除文件夹失败');
    } finally {
      deleteBusyRef.current = false;
      if (mountedRef.current) setDeletingFolder(null);
    }
  }

  function startRenameFolder(folder: string) {
    if (folder === DEFAULT_FOLDER || isRenamingFolder) return;
    setError('');
    setNotice('');
    setRenamingFolder(folder);
    setRenameFolderDraft(folder);
  }

  function closeRenameFolder() {
    if (isRenamingFolder) return;
    setRenamingFolder(null);
    setRenameFolderDraft('');
    setError('');
  }

  async function handleRenameFolder() {
    if (!renamingFolder || isRenamingFolder) return;
    const previousFolder = renamingFolder;
    const nextFolder = renameFolderDraft.trim();
    if (!nextFolder) {
      setError('请输入文件夹名称');
      return;
    }
    if (nextFolder === previousFolder) {
      closeRenameFolder();
      return;
    }
    if (folders.some((folder) => folder === nextFolder)) {
      setError(`文件夹“${nextFolder}”已存在，请换一个名称。`);
      return;
    }
    setIsRenamingFolder(true);
    setError('');
    try {
      const renamedFolder = await renameVideoLibraryFolder(previousFolder, nextFolder);
      if (!mountedRef.current) return;
      // 先迁移本机已读标记，再更新界面，避免改名后整库突然变成“新”。
      renameVideoLibraryReadFolder(previousFolder, renamedFolder);
      setFolders((previous) => Array.from(new Set(previous.map((folder) => folder === previousFolder ? renamedFolder : folder))));
      setOverviewCounts((previous) => {
        if (!(previousFolder in previous)) return previous;
        const next = { ...previous };
        next[renamedFolder] = next[previousFolder];
        delete next[previousFolder];
        return next;
      });
      setFolderUnreadCounts((previous) => {
        const count = previous.get(previousFolder);
        if (count === undefined) return previous;
        const next = new Map(previous);
        next.delete(previousFolder);
        next.set(renamedFolder, (next.get(renamedFolder) || 0) + count);
        return next;
      });
      setItems((previous) => previous.map((item) => item.folderName === previousFolder ? { ...item, folderName: renamedFolder } : item));
      setSelectedItem((previous) => previous && previous.folderName === previousFolder ? { ...previous, folderName: renamedFolder } : previous);
      setMovingItem((previous) => previous && previous.folderName === previousFolder ? { ...previous, folderName: renamedFolder } : previous);
      setFolderDraft((previous) => previous === previousFolder ? renamedFolder : previous);
      setMoveTargetFolder((previous) => previous === previousFolder ? renamedFolder : previous);
      if (retryDownloadRef.current.folder === previousFolder) retryDownloadRef.current.folder = renamedFolder;
      setLocalDownloadProgress((previous) => previous && previous.folderName === previousFolder ? { ...previous, folderName: renamedFolder } : previous);
      setSelectedFolder((previous) => previous === previousFolder ? renamedFolder : previous);
      setRenamingFolder(null);
      setRenameFolderDraft('');
      setNotice(`文件夹“${previousFolder}”已重命名为“${renamedFolder}”，所有设备都会同步`);
      void refreshUnreadSummary();
      void refresh({ folder: selectedFolder === previousFolder ? renamedFolder : selectedFolder }, true);
    } catch (renameError) {
      if (mountedRef.current) setError(renameError instanceof Error ? renameError.message : '重命名文件夹失败');
    } finally {
      if (mountedRef.current) setIsRenamingFolder(false);
    }
  }

  async function handleSaveNote(item: VideoLibraryItem, note: string) {
    try {
      const updated = await updateVideoLibraryItem(item.id, { note });
      setItems((previous) => previous.map((current) => current.id === updated.id ? updated : current));
      setSelectedItem(updated);
      setNotice('备注已保存，所有设备都会同步');
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : '保存备注失败');
    }
  }

  function startRename(item: VideoLibraryItem) {
    setRenamingId(item.id);
    setRenameDraft(item.originalName);
  }

  async function saveRename(item: VideoLibraryItem) {
    const originalName = renameDraft.trim();
    if (!originalName || originalName === item.originalName) {
      setRenamingId(null);
      return;
    }
    try {
      const updated = await updateVideoLibraryItem(item.id, { originalName });
      setItems((previous) => previous.map((current) => current.id === updated.id ? updated : current));
      if (selectedItem?.id === updated.id) setSelectedItem(updated);
      setRenamingId(null);
      setNotice('视频名称已保存，所有设备都会同步');
    } catch (renameError) {
      setError(renameError instanceof Error ? renameError.message : '保存视频名称失败');
    }
  }

  async function handleDelete(item: VideoLibraryItem) {
    await handleDeleteSelected([item]);
  }

  async function handleDeleteSelected(selection: VideoLibraryItem[], options?: { advancePreviewTo?: VideoLibraryItem | null }) {
    if (deleteBusyRef.current || downloadBusyRef.current || !selection.length) return;
    const targets = [...new Map(selection.map((item) => [item.id, item])).values()];
    const description = targets.length === 1 ? `“${targets[0].originalName}”` : `所选的 ${targets.length} 个视频`;
    if (!window.confirm(`确定删除${description}吗？\n\n仅删除本次勾选的素材，不删除文件夹。删除后所有设备的素材库都会同步移除，无法在素材库中恢复；已下载到电脑的文件不受影响。`)) return;
    deleteBusyRef.current = true;
    setIsDeleting(true);
    setError('');
    setNotice(`正在删除：0 / ${targets.length}`);
    try {
      const { deletedIds, failures } = await deleteVideoLibrarySelection(targets.map((item) => item.id), (completed, total) => {
        if (mountedRef.current) setNotice(`正在删除：${completed} / ${total}`);
      });
      if (!mountedRef.current) return;
      const deleted = new Set(deletedIds);
      setItems((previous) => previous.filter((item) => !deleted.has(item.id)));
      setCheckedVideoIds((previous) => new Set([...previous].filter((id) => !deleted.has(id))));
      if (selectedItem && deleted.has(selectedItem.id)) {
        const nextTarget = options?.advancePreviewTo && !deleted.has(options.advancePreviewTo.id)
          ? options.advancePreviewTo
          : null;
        if (nextTarget) openVideoPreview(nextTarget);
        else setSelectedItem(null);
      }
      retryDownloadRef.current.ids = retryDownloadRef.current.ids.filter((id) => !deleted.has(id));
      setNotice(`已删除 ${deletedIds.length} 个视频${failures.length ? `，${failures.length} 个未删除，可重新勾选或保留勾选后重试` : ''}。`);
      if (failures.length) setError(failures.slice(0, 3).map(({ id, message }) => `${targets.find((item) => item.id === id)?.originalName || id}：${message}`).join('；'));
      await refreshUnreadSummary();
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : '删除视频失败');
    } finally {
      deleteBusyRef.current = false;
      if (mountedRef.current) setIsDeleting(false);
    }
  }

  function openMoveDialog(item: VideoLibraryItem) {
    const firstAvailableFolder = folders.find((folder) => folder !== item.folderName) || '';
    setMovingItem(item);
    setMoveTargetFolder(firstAvailableFolder);
    setError('');
  }

  async function handleMoveVideo() {
    if (!movingItem || !moveTargetFolder || moveTargetFolder === movingItem.folderName || isMoving) return;
    setIsMoving(true);
    setError('');
    try {
      const updated = await updateVideoLibraryItem(movingItem.id, { folderName: moveTargetFolder });
      setItems((previous) => selectedFolder && selectedFolder !== updated.folderName
        ? previous.filter((item) => item.id !== updated.id)
        : previous.map((item) => item.id === updated.id ? updated : item));
      if (selectedItem?.id === updated.id) setSelectedItem(updated);
      setMovingItem(null);
      setMoveTargetFolder('');
      void refreshUnreadSummary();
      setNotice(`“${updated.originalName}”已移动到“${updated.folderName}”，所有设备都会同步`);
    } catch (moveError) {
      setError(moveError instanceof Error ? moveError.message : '移动视频失败');
    } finally {
      setIsMoving(false);
    }
  }

  async function handleSetShotRole(selection: VideoLibraryItem[], shotRole: 0 | 1, options?: { advancePreviewTo?: VideoLibraryItem | null }) {
    if (!selectedFolder || isChangingShotRole || !selection.length) return;
    const targets = [...new Map(selection.map((item) => [item.id, item])).values()];
    setIsChangingShotRole(true);
    setError('');
    try {
      const updated = await setVideoLibraryShotRole(targets.map((item) => item.id), selectedFolder, shotRole);
      const byId = new Map(updated.map((item) => [item.id, item]));
      setItems((previous) => previous.map((item) => byId.get(item.id) || item));
      setCheckedVideoIds((previous) => {
        const next = new Set(previous);
        targets.forEach((item) => next.delete(item.id));
        return next;
      });
      if (selectedItem && byId.has(selectedItem.id)) {
        const updatedSelected = byId.get(selectedItem.id)!;
        const leftCurrentView = (shotRoleView === 'shot-one') !== (Number(updatedSelected.shotRole) === 1);
        if (leftCurrentView && options && 'advancePreviewTo' in options) {
          if (options.advancePreviewTo) openVideoPreview(options.advancePreviewTo);
          else setSelectedItem(null);
        } else {
          setSelectedItem(updatedSelected);
        }
      }
      setNotice(shotRole === 1
        ? `已将 ${updated.length} 个素材移入“${selectedFolder} / 镜头一”，无需重新上传。`
        : `已将 ${updated.length} 个素材移回“${selectedFolder} / 普通素材”。`);
      await refreshUnreadSummary();
    } catch (moveError) {
      setError(moveError instanceof Error ? moveError.message : '移动镜头素材失败');
    } finally {
      setIsChangingShotRole(false);
    }
  }

  function warmVideoPreview(item: VideoLibraryItem, mode: 'metadata' | 'auto' = 'metadata') {
    if (previewWarmupRef.current?.id === item.id) {
      if (mode === 'auto' && previewWarmupRef.current.mode !== 'auto') {
        previewWarmupRef.current.mode = 'auto';
        previewWarmupRef.current.video.preload = 'auto';
      }
      return;
    }
    const previous = previewWarmupRef.current?.video;
    if (previous) {
      previous.removeAttribute('src');
      previous.load();
    }
    const video = document.createElement('video');
    video.preload = mode;
    video.muted = true;
    video.playsInline = true;
    video.src = item.streamUrl;
    video.load();
    previewWarmupRef.current = { id: item.id, video, mode };
  }

  function openVideoPreview(item: VideoLibraryItem) {
    if (unreadVideoIds.has(item.id)) {
      markVideoLibraryItemsRead([item]);
      setUnreadVideoIds((previous) => {
        const next = new Set(previous);
        next.delete(item.id);
        return next;
      });
      setFolderUnreadCounts((previous) => {
        const next = new Map(previous);
        const remaining = Math.max(0, (next.get(item.folderName) || 0) - 1);
        if (remaining) next.set(item.folderName, remaining);
        else next.delete(item.folderName);
        return next;
      });
    }
    setSelectedItem(item);
  }

  function handleSingleVideoDownload(item: VideoLibraryItem, options?: { keepPreviewOpen?: boolean }) {
    if (deleteBusyRef.current) return;
    if (!confirmSingleUnenhancedDownload(item)) return;
    setError('');
    try {
      startVideoLibraryBrowserDownload(item);
      if (!options?.keepPreviewOpen) setSelectedItem(null);
      setNotice('已交给浏览器下载，保存位置按浏览器设置执行，可在浏览器下载列表查看进度。');
    } catch (downloadError) {
      setError(downloadError instanceof Error ? downloadError.message : '启动下载失败，请重试。');
    }
  }

  useEffect(() => {
    if (!selectedItem) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      const isEditingField = Boolean(
        target && (
          target.tagName === 'INPUT'
          || target.tagName === 'TEXTAREA'
          || target.tagName === 'SELECT'
          || target.isContentEditable
        ),
      );

      if (event.key === 'Escape') {
        event.preventDefault();
        setSelectedItem(null);
        return;
      }
      if (isEditingField) return;

      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        if (prevPreviewItem) openVideoPreview(prevPreviewItem);
        return;
      }
      if (event.key === 'ArrowRight') {
        event.preventDefault();
        if (nextPreviewItem) openVideoPreview(nextPreviewItem);
        return;
      }
      if (event.key === ' ') {
        event.preventDefault();
        const video = previewVideoRef.current;
        if (video) {
          if (video.paused) void video.play().catch(() => {});
          else video.pause();
        }
        return;
      }
      if (event.key === 'c' || event.key === 'C' || event.key === 'Enter') {
        event.preventDefault();
        handleToggleCheckInPreview(selectedItem);
        return;
      }
      if (event.key === '1' && selectedFolder && !isChangingShotRole) {
        event.preventDefault();
        const nextShotRole: 0 | 1 = Number(selectedItem.shotRole) === 1 ? 0 : 1;
        void handleSetShotRole([selectedItem], nextShotRole, { advancePreviewTo: nextPreviewItem || prevPreviewItem });
        return;
      }
      if ((event.key === 'Delete' || event.key === 'Backspace') && !isDeleting && !isDownloadBusy) {
        event.preventDefault();
        void handleDeleteSelected([selectedItem], { advancePreviewTo: nextPreviewItem || prevPreviewItem });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    selectedItem,
    prevPreviewItem,
    nextPreviewItem,
    checkedVideoIds,
    autoAdvanceOnCheck,
    selectedFolder,
    isChangingShotRole,
    isDeleting,
    isDownloadBusy,
  ]);

  async function resolveDownloadFolder(forceChoose = false) {
    if (!supportsVideoLibraryLocalDownload()) throw new Error('请选择最新版 Chrome 或 Edge，并通过 HTTPS 打开系统，才能选择电脑保存文件夹。');
    if (!forceChoose && localFolderHandle && isVideoLibraryDestinationCurrent(localFolderUpdatedAt)) {
      if (!await ensureVideoLibraryLocalFolderPermission(localFolderHandle)) throw new Error('没有文件夹写入权限，请点击“更换保存位置”重新选择并授权。');
      return localFolderHandle;
    }
    // 直接从用户点击调用选择器；不要先请求服务器，以免浏览器拦截文件夹窗口。
    const binding = await chooseVideoLibraryLocalFolder();
    setLocalFolderHandle(binding.handle);
    setLocalFolderName(binding.handle.name);
    setLocalFolderUpdatedAt(binding.updatedAt);
    return binding.handle;
  }

  async function changeDownloadFolder() {
    if (downloadBusyRef.current) return;
    downloadBusyRef.current = true;
    setIsDownloadBusy(true);
    setError('');
    try {
      const handle = await resolveDownloadFolder(true);
      setNotice(`批量保存位置已更换为“${handle.name}”，今天的批量下载都使用这里。已有文件不会移动。`);
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') setNotice('已取消更换，原保存位置不变。');
      else setError(error instanceof Error ? error.message : '更换保存位置失败');
    } finally { downloadBusyRef.current = false; setIsDownloadBusy(false); }
  }

  function removeLocalUnreadItem(item: VideoLibraryItem) {
    setUnreadVideoIds((previous) => {
      const next = new Set(previous);
      next.delete(item.id);
      return next;
    });
    setFolderUnreadCounts((previous) => {
      const next = new Map(previous);
      const remaining = Math.max(0, (next.get(item.folderName) || 0) - 1);
      if (remaining) next.set(item.folderName, remaining);
      else next.delete(item.folderName);
      return next;
    });
  }

  async function waitWhileLocalDownloadPaused() {
    while (localDownloadControlRef.current === 'paused') {
      await new Promise((resolve) => window.setTimeout(resolve, 250));
    }
  }

  function localDownloadWasStopped() {
    return localDownloadControlRef.current === 'stopped';
  }

  async function handleDownloadNewMaterials(requestedIds?: number[], folder = selectedFolder) {
    if (!folder || downloadBusyRef.current || deleteBusyRef.current || isLocalBindingLoading) return;
    if (requestedIds && !requestedIds.length) return;
    downloadBusyRef.current = true;
    setIsDownloadBusy(true);
    setError('');
    setNotice('正在准备下载，请选择或确认今天的保存位置…');
    let downloadStage: 'choosing-folder' | 'preparing' = 'choosing-folder';
    try {
      const handle = await resolveDownloadFolder();
      downloadStage = 'preparing';
      if (!mountedRef.current) return;

      const [{ items: folderItems }, index, summary] = await Promise.all([
        getVideoLibrary({ folder, query: '' }),
        loadVideoLibraryLocalIndex(handle, folder),
        getVideoLibrarySummary(),
      ]);
      if (!mountedRef.current) return;
      const beforeReconcile = applyUnreadSummary(summary);
      // Already-read files cannot be pending new materials. Avoid rehashing the
      // entire local library before every incremental batch.
      if (!requestedIds) await reconcileVideoLibraryLocalIndex(handle, index, folderItems.filter((item) => beforeReconcile.unreadIds.has(item.id)));
      const unread = applyUnreadSummary(summary);
      if (!mountedRef.current) return;
      const pendingItems = folderItems.filter((item) => requestedIds ? requestedIds.includes(item.id) : unread.unreadIds.has(item.id));
      if (requestedIds && pendingItems.length !== new Set(requestedIds).size) throw new Error('部分所选素材已被移动、删除或被增强版替换，请刷新后重新勾选。');
      if (!pendingItems.length) {
        setLocalDownloadProgress({ folderName: folder, status: 'completed', total: 0, completed: 0, downloaded: 0, duplicates: 0, failed: 0, currentName: '', errors: [] });
        setNotice('没有带“新”标签的待下载素材。要下载历史素材，请勾选后点击“下载所选”。');
        return;
      }
      if (!(pendingItems.length === 1 ? confirmSingleUnenhancedDownload(pendingItems[0]) : confirmBatchUnenhancedDownload(pendingItems))) { setNotice('已取消下载。'); return; }

      retryDownloadRef.current = { folder, ids: pendingItems.map((item) => item.id) };
      localDownloadControlRef.current = 'running';
      let progress: LocalDownloadProgress = {
        folderName: folder,
        status: 'running',
        total: pendingItems.length,
        completed: 0,
        downloaded: 0,
        duplicates: 0,
        failed: 0,
        currentName: '',
        errors: [],
      };
      setLocalDownloadProgress(progress);
      setNotice(`正在保存到“${handle.name}”，共 ${pendingItems.length} 个视频。`);

      for (const item of pendingItems) {
        await waitWhileLocalDownloadPaused();
        if (localDownloadWasStopped()) break;
        progress = { ...progress, status: 'running', currentName: item.downloadName || item.originalName };
        setLocalDownloadProgress(progress);
        const controller = new AbortController();
        localDownloadAbortRef.current = controller;
        try {
          const result = await downloadVideoLibraryItemLocally({ item, handle, index, signal: controller.signal });
          if (unread.unreadIds.has(item.id)) removeLocalUnreadItem(item);
          retryDownloadRef.current.ids = retryDownloadRef.current.ids.filter((id) => id !== item.id);
          setCheckedVideoIds((previous) => { const next = new Set(previous); next.delete(item.id); return next; });
          progress = {
            ...progress,
            completed: progress.completed + 1,
            downloaded: progress.downloaded + (result.status === 'downloaded' ? 1 : 0),
            duplicates: progress.duplicates + (result.status === 'duplicate' ? 1 : 0),
          };
        } catch (downloadError) {
          if (localDownloadWasStopped() && downloadError instanceof DOMException && downloadError.name === 'AbortError') break;
          const message = downloadError instanceof Error ? downloadError.message : '下载失败';
          progress = {
            ...progress,
            completed: progress.completed + 1,
            failed: progress.failed + 1,
            errors: [...progress.errors, `${item.originalName}：${message}`],
          };
        } finally {
          localDownloadAbortRef.current = null;
        }
        progress = { ...progress, status: localDownloadControlRef.current };
        setLocalDownloadProgress(progress);
      }

      const stopped = localDownloadWasStopped();
      progress = { ...progress, status: stopped ? 'stopped' : 'completed', currentName: '' };
      setLocalDownloadProgress(progress);
      void refreshUnreadSummary();
      setNotice(stopped
        ? `下载已终止：已保存 ${progress.downloaded} 个，跳过重复 ${progress.duplicates} 个，未完成素材可以点击“重试未完成”。`
        : `已保存到“${handle.name}”：保存 ${progress.downloaded} 个，跳过重复 ${progress.duplicates} 个，失败 ${progress.failed} 个。`);
    } catch (downloadError) {
      if (downloadError instanceof DOMException && downloadError.name === 'AbortError' && downloadStage === 'choosing-folder') {
        setNotice('浏览器未完成保存文件夹选择，或拒绝使用该位置；下载尚未开始。请在“下载”中新建普通文件夹后重试。');
      }
      else { setNotice(''); setError(downloadError instanceof Error ? downloadError.message : '下载失败'); }
    } finally {
      downloadBusyRef.current = false;
      setIsDownloadBusy(false);
    }
  }

  function toggleLocalDownloadPause() {
    if (!localDownloadProgress || !['running', 'paused'].includes(localDownloadProgress.status)) return;
    const next = localDownloadControlRef.current === 'paused' ? 'running' : 'paused';
    localDownloadControlRef.current = next;
    setLocalDownloadProgress((previous) => previous ? { ...previous, status: next } : previous);
  }

  function stopLocalDownload() {
    localDownloadControlRef.current = 'stopped';
    localDownloadAbortRef.current?.abort();
    setLocalDownloadProgress((previous) => previous ? { ...previous, status: 'stopped', currentName: '' } : previous);
  }

  async function handleRetryVideoEnhancement(item: VideoLibraryItem) {
    const enhancementId = item.enhancement?.id;
    if (!enhancementId || retryingEnhancementId !== null) return;
    setError('');
    setNotice('');
    setRetryingEnhancementId(enhancementId);
    try {
      await retryVideoEnhancement(enhancementId);
      setItems((current) => current.map((currentItem) => currentItem.id === item.id && currentItem.enhancement
        ? {
            ...currentItem,
            enhancement: {
              ...currentItem.enhancement,
              status: 'queued',
              errorMessage: '',
              attemptCount: 0,
            },
          }
        : currentItem));
      setNotice('已重新提交，正在上传原视频并启动画质增强。');
      await refresh();
    } catch (retryError) {
      setError(retryError instanceof Error ? retryError.message : '重试失败');
    } finally {
      setRetryingEnhancementId(null);
    }
  }

  function renderVideoCard(item: VideoLibraryItem) {
    const isShotOne = Number(item.shotRole) === 1;
    const isUnread = unreadVideoIds.has(item.id);
    const shortEdge = Math.min(Number(item.width || 0), Number(item.height || 0));
    const canEnhanceTo1080p = item.variant !== 'enhanced' && shortEdge > 0 && shortEdge <= 512;
    const enhancementStatusLabel: Record<string, string> = {
      checking: '正在检测原视频分辨率',
      queued: '已排队，等待提交增强',
      submitted: '已提交 AI MediaKit',
      processing: 'AI MediaKit 正在增强',
      downloading: '增强完成，正在下载1080P版本',
      normalizing: '增强完成，正在校准尺寸并保存',
      failed: '画质增强失败',
    };
    return (
      <article key={item.id} className="min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm transition-shadow hover:shadow-md">
        <label className="flex cursor-pointer items-center gap-2 border-b border-slate-100 px-3 py-2 text-xs font-bold text-slate-600">
          <input type="checkbox" aria-label={`选择 ${item.originalName}`} checked={checkedVideoIds.has(item.id)} disabled={isDownloadBusy || isDeleting} onChange={(event) => {
            const checked = event.target.checked;
            setCheckedVideoIds((previous) => { const next = new Set(previous); if (checked) next.add(item.id); else next.delete(item.id); return next; });
          }} className="size-4 accent-sky-600" />
          {checkedVideoIds.has(item.id) ? '已选择' : '选择素材'}
        </label>
        <button
          type="button"
          onPointerEnter={() => warmVideoPreview(item)}
          onFocus={() => warmVideoPreview(item)}
          onTouchStart={() => warmVideoPreview(item)}
          onClick={() => openVideoPreview(item)}
          aria-label={`播放 ${item.originalName}`}
          className="group relative flex aspect-video w-full items-center justify-center overflow-hidden bg-slate-900 text-left"
        >
          <Video className="size-8 text-slate-600" />
          <VideoLibraryThumbnail src={item.thumbnailUrl} />
          <span className="absolute inset-0 flex items-center justify-center bg-slate-950/0 text-white transition-colors group-hover:bg-slate-950/30">
            <Play className="size-7 opacity-0 drop-shadow transition-opacity group-hover:opacity-100" />
          </span>
          {isUnread && <span className="absolute right-2 top-2 rounded-full bg-red-500 px-2 py-0.5 text-[10px] font-black text-white shadow-sm">新</span>}
        </button>
        <div className="p-2.5">
          <div className="flex items-center gap-1">
            {renamingId === item.id ? (
              <input
                autoFocus
                value={renameDraft}
                onChange={(event) => setRenameDraft(event.target.value)}
                onBlur={() => void saveRename(item)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') void saveRename(item);
                  if (event.key === 'Escape') setRenamingId(null);
                }}
                className="min-w-0 flex-1 rounded-md border border-sky-300 bg-sky-50 px-1.5 py-1 text-xs font-black outline-none"
              />
            ) : (
              <h3 onDoubleClick={() => startRename(item)} className="min-w-0 flex-1 cursor-text truncate text-xs font-black" title="双击修改名称">
                {item.originalName}
              </h3>
            )}
            <button type="button" onClick={() => openVideoPreview(item)} className={cn('shrink-0 rounded-md px-1.5 py-1 text-[10px] font-black', item.note ? 'bg-amber-100 text-amber-700' : 'bg-slate-100 text-slate-400 hover:bg-slate-200')}>
              备注
            </button>
          </div>
          <div className="mt-1 flex items-center justify-between text-[10px] font-semibold text-slate-400">
            <span>{formatVideoLibrarySize(item.fileSize)}{item.width > 0 && item.height > 0 ? ` · ${item.width}×${item.height}` : ''}</span>
            <span>{formatVideoLibraryTime(item.createdAt)}</span>
          </div>
          {item.variant === 'enhanced' && (
            <div className="mt-2 rounded-lg bg-emerald-50 px-2 py-1.5 text-[10px] font-black text-emerald-700">已完成标准版 1080P 画质增强</div>
          )}
          {item.enhancement && !['completed', 'skipped'].includes(item.enhancement.status) && (
            <div className={cn('mt-2 rounded-lg px-2 py-1.5 text-[10px] font-bold', item.enhancement.status === 'failed' ? 'bg-red-50 text-red-600' : 'bg-cyan-50 text-cyan-700')}>
              <div>{enhancementStatusLabel[item.enhancement.status] || '正在后台增强至 1080P'}</div>
              {item.enhancement.errorMessage && <div className="mt-0.5 line-clamp-2 font-medium">{item.enhancement.errorMessage}</div>}
              {item.enhancement.status === 'failed' && (
                <button
                  type="button"
                  disabled={retryingEnhancementId !== null}
                  className="mt-1 inline-flex items-center gap-1 rounded-md bg-white px-2 py-1 font-black text-red-600 ring-1 ring-red-200 disabled:cursor-wait disabled:opacity-60"
                  onClick={() => void handleRetryVideoEnhancement(item)}
                >
                  {retryingEnhancementId === item.enhancement.id && <Loader2 className="size-3 animate-spin" />}
                  {retryingEnhancementId === item.enhancement.id ? '正在重试' : '重新尝试'}
                </button>
              )}
            </div>
          )}
          {item.note && <p className="mt-2 line-clamp-2 rounded-lg bg-amber-50 px-2 py-1.5 text-[10px] font-bold leading-4 text-amber-700">{item.note}</p>}
          <div className="mt-2 flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => void handleSingleVideoDownload(item)}
              disabled={isDeleting}
              className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg bg-slate-100 py-1.5 text-[10px] font-black text-slate-600 hover:bg-slate-200 disabled:cursor-wait disabled:opacity-60"
            >
              <Download className="size-3" />下载
            </button>
            <button type="button" disabled={isChangingShotRole || isDeleting || isDownloadBusy} onClick={() => void handleSetShotRole([item], isShotOne ? 0 : 1)} className="inline-flex flex-1 items-center justify-center rounded-lg bg-amber-50 px-2 py-1.5 text-[10px] font-black text-amber-700 hover:bg-amber-100 disabled:opacity-50">
              {isShotOne ? '移回普通素材' : '移入镜头一'}
            </button>
            <button type="button" onClick={() => openMoveDialog(item)} className="inline-flex size-7 items-center justify-center rounded-lg text-slate-400 hover:bg-sky-50 hover:text-sky-600" title="移动到其他文件夹">
              <FolderInput className="size-3.5" />
            </button>
            {canEnhanceTo1080p && !item.enhancement && (
              <button
                type="button"
                onClick={() => {
                  void startVideoEnhancement(item.id)
                    .then(() => refresh())
                    .catch((enhanceError) => setError(enhanceError instanceof Error ? enhanceError.message : '启动画质增强失败'));
                }}
                className="inline-flex h-7 items-center justify-center rounded-lg bg-cyan-50 px-2 text-[10px] font-black text-cyan-700 hover:bg-cyan-100"
                title="增强完成后用1080P版本替换原片"
              >增强1080P</button>
            )}
            <button type="button" disabled={isDeleting || isDownloadBusy} onClick={() => void handleDelete(item)} className="inline-flex size-7 items-center justify-center rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-500 disabled:opacity-50" title="删除视频">
              <Trash2 className="size-3.5" />
            </button>
          </div>
        </div>
      </article>
    );
  }

  return (
    <div className="video-library-v2 min-h-screen bg-slate-100 text-slate-900">
      {notice && (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-none fixed inset-x-0 top-4 z-50 flex justify-center px-4"
        >
          <div className="pointer-events-auto flex max-w-xl items-center gap-2 rounded-2xl border border-emerald-200/80 bg-white/95 px-4 py-2.5 text-xs font-black text-emerald-700 shadow-lg shadow-slate-900/10 backdrop-blur">
            <CheckCircle2 className="size-4 shrink-0 text-emerald-500" />
            <span>{notice}</span>
          </div>
        </div>
      )}
      <ModuleTopBar
        current="video-library"
        onBack={onBack}
        onNavigate={onNavigate}
        subLeft={
          <>
            <button
              type="button"
              onClick={() => void refresh()}
              className="glacier-bar-btn glacier-bar-btn-tint"
              title="刷新素材库"
            >
              <RotateCw className={cn('size-3.5', isRefreshing && 'animate-spin')} strokeWidth={2.2} />
              <span>刷新</span>
            </button>
            <button
              type="button"
              onClick={() => void handleMarkAllRead()}
              disabled={isMarkingAllRead || unreadVideoIds.size === 0}
              className="glacier-bar-btn"
              title="将视频素材库中所有未读视频标为已读"
            >
              {isMarkingAllRead ? <Loader2 className="size-3.5 animate-spin" /> : <CheckCheck className="size-3.5 text-emerald-600" strokeWidth={2.2} />}
              <span className="hidden sm:inline">全部标为已读</span><span className="sm:hidden">全部已读</span>
            </button>
            <button
              type="button"
              onClick={() => { setError(''); setNewFolderDraft(''); setIsFolderOpen(true); }}
              className="glacier-bar-btn-primary"
            >
              <FolderPlus className="size-3.5" strokeWidth={2.2} />
              <span>新建文件夹</span>
            </button>
          </>
        }
      />
      <main className="px-3 py-4 md:px-6">
      <section className="vl-bar mx-auto max-w-7xl rounded-2xl border border-white/80 bg-white/90 p-3 shadow-sm md:p-4">
        {error && (
          <div className={cn('flex items-center justify-between gap-3 rounded-2xl bg-red-50 px-4 py-2.5 text-xs font-bold text-red-600', (selectedFolder || isFolderHome) && 'mb-3')}>
            <span>{error}</span>
            <button type="button" onClick={() => setError('')} className="rounded-lg p-1 text-red-400 hover:bg-red-100 hover:text-red-600" aria-label="关闭错误提示">
              <X className="size-3.5" />
            </button>
          </div>
        )}
        {isFolderHome && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setSelectedCategoryId(ALL_CATEGORY_ID)}
                className={cn(
                  'inline-flex h-9 items-center gap-2 rounded-xl border px-3.5 text-xs font-black transition-all duration-150',
                  selectedCategoryId === ALL_CATEGORY_ID
                    ? categoryActiveStyle(ALL_CATEGORY_ID)
                    : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900'
                )}
              >
                <span className={cn('size-2 rounded-full', selectedCategoryId === ALL_CATEGORY_ID ? 'bg-white' : categoryDotColor(ALL_CATEGORY_ID))} />
                <span>全部</span>
                <span className={cn('rounded-md px-1.5 py-0.5 text-[10px] font-black tabular-nums', selectedCategoryId === ALL_CATEGORY_ID ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-500')}>
                  {sortedFolders.length}
                </span>
              </button>
              {categories.map((category) => {
                const count = categoryStats.counts.get(category.id) || 0;
                const unread = categoryStats.unreadCounts.get(category.id) || 0;
                const active = selectedCategoryId === category.id;
                return (
                  <button
                    key={category.id}
                    type="button"
                    onClick={() => setSelectedCategoryId(category.id)}
                    className={cn(
                      'relative inline-flex h-9 items-center gap-2 rounded-xl border px-3.5 text-xs font-black transition-all duration-150',
                      active
                        ? categoryActiveStyle(category.id)
                        : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900'
                    )}
                  >
                    <span className={cn('size-2 rounded-full', active ? 'bg-white' : categoryDotColor(category.id))} />
                    <span>{category.name}</span>
                    <span className={cn('rounded-md px-1.5 py-0.5 text-[10px] font-black tabular-nums', active ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-500')}>
                      {count}
                    </span>
                    {unread > 0 && (
                      <span className="absolute -right-1 -top-1 size-2.5 rounded-full bg-rose-500 ring-2 ring-white" title={`${unread} 个未看视频`} />
                    )}
                  </button>
                );
              })}
              {categoryStats.otherCount > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedCategoryId(OTHER_CATEGORY_ID)}
                  className={cn(
                    'relative inline-flex h-9 items-center gap-2 rounded-xl border px-3.5 text-xs font-black transition-all duration-150',
                    selectedCategoryId === OTHER_CATEGORY_ID
                      ? categoryActiveStyle(OTHER_CATEGORY_ID)
                      : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900'
                  )}
                >
                  <span className={cn('size-2 rounded-full', selectedCategoryId === OTHER_CATEGORY_ID ? 'bg-white' : categoryDotColor(OTHER_CATEGORY_ID))} />
                  <span>其他</span>
                  <span className={cn('rounded-md px-1.5 py-0.5 text-[10px] font-black tabular-nums', selectedCategoryId === OTHER_CATEGORY_ID ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-500')}>
                    {categoryStats.otherCount}
                  </span>
                  {categoryStats.otherUnread > 0 && (
                    <span className="absolute -right-1 -top-1 size-2.5 rounded-full bg-rose-500 ring-2 ring-white" title={`${categoryStats.otherUnread} 个未看视频`} />
                  )}
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={() => {
                setCategoryError('');
                setNewCategoryName('');
                setNewCategoryKeywords('');
                setIsCategoryModalOpen(true);
              }}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-bold text-slate-600 transition-colors hover:border-sky-300 hover:bg-sky-50 hover:text-sky-700"
              title="新增或管理款式分类"
            >
              <Plus className="size-3.5" strokeWidth={2.4} />
              <span>新增类别</span>
            </button>
          </div>
        )}
        {selectedFolder && (
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <button type="button" onClick={() => setSelectedFolder('')} className="vl-primary-btn inline-flex h-11 shrink-0 cursor-pointer whitespace-nowrap items-center justify-center gap-2 rounded-xl border-2 border-slate-800 bg-slate-900 px-4 text-sm font-black text-white shadow-sm transition-all hover:-translate-y-0.5 hover:bg-slate-800 hover:shadow-md">
              <ArrowLeft className="size-4" />返回文件夹
            </button>
            <div role="group" aria-label="素材类型" className="vl-role-track grid flex-1 grid-cols-2 gap-2 rounded-2xl bg-slate-100 p-1.5">
              {([
                { id: 'regular', label: '普通素材', description: '轻剪默认均分镜头3～6（镜头2留实拍，可切2～6）', icon: Film },
                { id: 'shot-one', label: '镜头一', description: '轻剪全部放入镜头1', icon: Video },
              ] as const).map(({ id, label, description, icon: Icon }) => {
                const active = shotRoleView === id;
                const count = items.filter((item) => (Number(item.shotRole) === 1) === (id === 'shot-one')).length;
                return (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setShotRoleView(id)}
                    className={cn(
                      'rounded-xl border border-transparent px-2 py-2 text-sm transition-colors sm:px-3',
                      active ? 'border-sky-200 bg-white text-sky-800 shadow-sm' : 'text-slate-600 hover:bg-white/70',
                    )}
                  >
                    <span className="flex flex-wrap items-center justify-center gap-x-1.5 font-bold">
                      <Icon className="size-4 shrink-0" aria-hidden="true" />
                      {label}
                      <span className="text-xs tabular-nums">（{count}）</span>
                    </span>
                    <span className="mt-0.5 block text-[10px] font-semibold">{description}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </section>

      <div className="mx-auto mt-4 max-w-7xl">
        {localDownloadProgress && (
          <div className="mb-4 rounded-2xl border border-emerald-100 bg-emerald-50/70 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2 text-sm font-black text-slate-700">
                  {localDownloadProgress.status === 'completed' ? <CheckCircle2 className="size-4 text-emerald-500" /> : localDownloadProgress.status === 'running' ? <Loader2 className="size-4 animate-spin text-emerald-500" /> : <Download className="size-4 text-emerald-500" />}
                  {localDownloadProgress.status === 'running' ? '正在保存视频' : localDownloadProgress.status === 'paused' ? '下载已暂停' : localDownloadProgress.status === 'stopped' ? '下载已终止' : '本次下载完成'}
                </div>
                <p className="mt-1 text-[11px] font-bold text-slate-500">已处理 {localDownloadProgress.completed}/{localDownloadProgress.total} · 新保存 {localDownloadProgress.downloaded} · 跳过重复 {localDownloadProgress.duplicates} · 失败 {localDownloadProgress.failed} · 剩余 {Math.max(0, localDownloadProgress.total - localDownloadProgress.completed)}</p>
              </div>
              {(localDownloadProgress.status === 'running' || localDownloadProgress.status === 'paused') && (
                <div className="flex gap-2">
                  <button type="button" onClick={toggleLocalDownloadPause} className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-white px-3 py-1.5 text-[11px] font-black text-emerald-700 hover:bg-emerald-100">
                    {localDownloadProgress.status === 'paused' ? <Play className="size-3" /> : <Pause className="size-3" />}{localDownloadProgress.status === 'paused' ? '继续' : '暂停'}
                  </button>
                  <button type="button" onClick={stopLocalDownload} className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white px-3 py-1.5 text-[11px] font-black text-red-600 hover:bg-red-50"><Square className="size-3" />终止</button>
                </div>
              )}
              {(localDownloadProgress.status === 'completed' || localDownloadProgress.status === 'stopped') && retryDownloadRef.current.ids.length > 0 && (
                <button type="button" disabled={isDownloadBusy} onClick={() => void handleDownloadNewMaterials([...retryDownloadRef.current.ids], retryDownloadRef.current.folder)} className="inline-flex items-center gap-1 rounded-lg bg-amber-500 px-3 py-1.5 text-[11px] font-black text-white hover:bg-amber-600 disabled:opacity-50"><RefreshCw className="size-3" />重试未完成</button>
              )}
            </div>
            <div className="mt-3 h-2 overflow-hidden rounded-full bg-emerald-100">
              <div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${localDownloadProgress.total ? (localDownloadProgress.completed / localDownloadProgress.total) * 100 : 100}%` }} />
            </div>
            {localDownloadProgress.currentName && <p className="mt-2 truncate text-[11px] font-semibold text-slate-500">当前：{localDownloadProgress.currentName}</p>}
            {localDownloadProgress.errors.length > 0 && <div className="mt-3 max-h-24 overflow-y-auto rounded-xl bg-white/80 px-3 py-2 text-[10px] font-bold leading-5 text-red-500">{localDownloadProgress.errors.map((message) => <p key={message}>{message}</p>)}</div>}
          </div>
        )}
      </div>

      <section className="mx-auto mt-4 max-w-7xl space-y-5">
        {isLoading ? (
          <div className="flex items-center justify-center rounded-2xl border border-white/80 bg-white/80 py-20 text-sm font-bold text-slate-400"><Loader2 className="mr-2 size-5 animate-spin" />正在读取共享视频库</div>
        ) : !isCurrentViewLoaded ? (
          <div className="rounded-2xl bg-white p-8 text-center text-sm text-slate-500">{error ? '未能读取素材，请点击上方刷新重试。' : '正在切换文件夹…'}</div>
        ) : isFolderHome ? (
          folderHomeContent
        ) : groupedItems.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white/70 py-20 text-center">
            <FolderOpen className="mx-auto size-9 text-slate-300" />
            <h2 className="mt-3 text-lg font-black text-slate-600">这个文件夹里还没有视频</h2>
            <p className="mt-1 text-sm font-semibold text-slate-400">可以从这里上传第一条视频</p>
            <button type="button" onClick={() => openUpload(selectedFolder)} className="mt-5 inline-flex items-center gap-2 rounded-xl bg-sky-500 px-4 py-2.5 text-sm font-black text-white"><Plus className="size-4" />上传视频</button>
          </div>
        ) : groupedItems.map(([folder, folderItems]) => (
          <div key={folder}>
            <div className="mb-4 flex flex-wrap items-center gap-2">
              <FolderOpen className="size-4 text-sky-500" />
              <h2 className="text-base font-black">{folder}</h2>
              {folder !== DEFAULT_FOLDER && (
                <button type="button" onClick={() => startRenameFolder(folder)} disabled={deletingFolder !== null || isDeleting || isDownloadBusy || isRenamingFolder} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-black text-slate-500 hover:border-sky-300 hover:text-sky-600 disabled:cursor-not-allowed disabled:opacity-50" title="重命名文件夹" aria-label={`重命名${folder}文件夹`}>
                  <Pencil className="size-3" />重命名
                </button>
              )}
              <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[11px] font-black text-slate-500">{folderItems.length}</span>
              {(folderUnreadCounts.get(folder) || 0) > 0 && <span className="rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-black text-red-500">{folderUnreadCounts.get(folder)} 个未看</span>}
              <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
                <label className="flex items-center gap-1 text-xs font-bold text-slate-600">
                  <input type="checkbox" aria-label="全选当前显示素材" disabled={isDownloadBusy || isDeleting} checked={folderItems.length > 0 && folderItems.every((item) => checkedVideoIds.has(item.id))} onChange={(event) => {
                    const checked = event.target.checked;
                    setCheckedVideoIds((previous) => { const next = new Set(previous); folderItems.forEach((item) => checked ? next.add(item.id) : next.delete(item.id)); return next; });
                  }} />全选当前显示
                </label>
                <button type="button" disabled={isChangingShotRole || isDeleting || isDownloadBusy || !folderItems.some((item) => checkedVideoIds.has(item.id))} onClick={() => void handleSetShotRole(folderItems.filter((item) => checkedVideoIds.has(item.id)), shotRoleView === 'shot-one' ? 0 : 1)} className="inline-flex items-center gap-1 rounded-lg bg-amber-500 px-3 py-1.5 text-[11px] font-black text-white disabled:opacity-50">
                  {isChangingShotRole ? '正在移动' : shotRoleView === 'shot-one' ? '批量移回普通素材' : '批量移入镜头一'}
                </button>
                <button type="button" disabled={isDeleting || isDownloadBusy || isLocalBindingLoading || !folderItems.some((item) => checkedVideoIds.has(item.id))} onClick={() => void handleDownloadNewMaterials(folderItems.filter((item) => checkedVideoIds.has(item.id)).map((item) => item.id), folder)} className="inline-flex items-center gap-1 rounded-lg bg-sky-600 px-3 py-1.5 text-[11px] font-black text-white disabled:opacity-50"><Download className="size-3.5" />下载所选（{folderItems.filter((item) => checkedVideoIds.has(item.id)).length}）</button>
                <button type="button" disabled={isDeleting || isDownloadBusy || !folderItems.some((item) => checkedVideoIds.has(item.id))} onClick={() => void handleDeleteSelected(folderItems.filter((item) => checkedVideoIds.has(item.id)))} className="inline-flex items-center gap-1 rounded-lg bg-red-600 px-3 py-1.5 text-[11px] font-black text-white hover:bg-red-700 disabled:opacity-50">{isDeleting ? <Loader2 className="size-3.5 animate-spin" /> : <Trash2 className="size-3.5" />}{isDeleting ? '正在删除' : `删除所选（${folderItems.filter((item) => checkedVideoIds.has(item.id)).length}）`}</button>
                <button
                  type="button"
                  onClick={() => void handleDownloadNewMaterials(undefined, folder)}
                  disabled={isLocalBindingLoading || isDownloadBusy}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 text-[11px] font-black text-white shadow-sm hover:bg-emerald-600 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {localDownloadProgress?.folderName === folder && localDownloadProgress.status === 'running' ? <Loader2 className="size-3.5 animate-spin" /> : <Download className="size-3.5" />}
                  下载新素材（{folderUnreadCounts.get(folder) || 0}）
                </button>
                <button
                  type="button"
                  onClick={() => void changeDownloadFolder()}
                  disabled={isDownloadBusy || isLocalBindingLoading}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-black text-slate-600 hover:border-sky-300 hover:text-sky-700 disabled:opacity-50"
                  title={localFolderName && isVideoLibraryDestinationCurrent(localFolderUpdatedAt) ? `当前批量保存位置：${localFolderName}（点击更换，当天有效）` : '设置批量下载保存位置（当天有效）'}
                >
                  <FolderCog className="size-3.5" />
                  {localFolderName && isVideoLibraryDestinationCurrent(localFolderUpdatedAt) ? `保存到：${localFolderName}` : '更换保存位置'}
                </button>
                <button type="button" onClick={() => openUpload(folder)} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-black text-slate-600 hover:bg-slate-50"><Plus className="size-3" />上传</button>
              </div>
            </div>
            <div className="space-y-6">
              {groupVideosByDate(folderItems).map((dateGroup) => (
                <section key={dateGroup.key}>
                  <div className="mb-2 flex items-center gap-3">
                    <h3 className="shrink-0 text-2xl font-black text-slate-800 md:text-3xl">{dateGroup.label}</h3>
                    <span className="text-[11px] font-bold text-slate-400">{dateGroup.items.length} 个素材</span>
                    <div className="h-px flex-1 bg-slate-200" />
                  </div>
                  <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
                    {dateGroup.items.map(renderVideoCard)}
                  </div>
                </section>
              ))}
            </div>
          </div>
        ))}
      </section>

      <input ref={inputRef} type="file" accept="video/*,.mp4,.m4v,.mov,.webm,.avi,.mkv" multiple className="hidden" onChange={(event) => void handleUpload(event)} />

      {isUploadOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4" onMouseDown={() => !isUploading && setIsUploadOpen(false)}>
          <div className="vl-modal w-full max-w-lg rounded-3xl border border-white/80 bg-white p-6 shadow-2xl" onMouseDown={(event) => event.stopPropagation()}>
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-xl font-black">批量上传共享视频</h2>
                <p className="mt-1 text-xs font-semibold text-slate-400">一次可选择多个视频，原文件不压缩，不限文件大小</p>
                <p className="mt-1 text-xs font-semibold text-cyan-600">480P及以下视频入库后自动在后台增强至1080P，完成后替换原片</p>
              </div>
              <button type="button" onClick={() => setIsUploadOpen(false)} disabled={isUploading} className="rounded-xl p-2 text-slate-400 hover:bg-slate-100 disabled:opacity-40"><X className="size-5" /></button>
            </div>
            <label className="mt-5 block text-sm font-black text-slate-600">全部保存到文件夹</label>
            <input value={folderDraft} onChange={(event) => setFolderDraft(event.target.value)} disabled={isUploading} list="video-library-folders" placeholder="例如：通用素材、富贵牡丹" className="mt-2 h-11 w-full rounded-2xl border border-slate-200 bg-slate-50 px-3 text-sm font-bold outline-none focus:border-sky-300 focus:bg-white disabled:opacity-60" />
            <datalist id="video-library-folders">{folders.map((folder) => <option key={folder} value={folder} />)}</datalist>

            {uploadProgress && (
              <div className="mt-5 rounded-2xl bg-slate-50 p-4">
                <div className="flex items-center justify-between text-xs font-black text-slate-600">
                  <span>{isUploading ? `上传进度 ${uploadProgress.percent}%` : '上传完成'}</span>
                  <span>{uploadProgress.completed}/{uploadProgress.total}</span>
                </div>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-200">
                  <div className="h-full rounded-full bg-sky-500 transition-all" style={{ width: `${uploadProgress.percent}%` }} />
                </div>
                {isUploading && <div className="mt-3 space-y-2 text-xs font-semibold text-slate-600">
                  <div className="text-sky-700">{uploadProgress.speed > 0 ? formatVideoLibrarySize(uploadProgress.speed) + '/秒' : '正在处理'}
                    {uploadProgress.remaining > 0 && ' · 预计还需 ' + (uploadProgress.remaining > 60 ? Math.ceil(uploadProgress.remaining / 60) + ' 分钟' : uploadProgress.remaining + ' 秒')}</div>
                  {uploadProgress.active.map((row, i) => <div key={i} className="flex gap-3">
                    <span className="min-w-0 flex-1 truncate" title={row.name}>{row.name}</span>
                    <span>{row.stage}</span><span className="w-10 text-right tabular-nums">{row.percent}%</span>
                  </div>)}
                </div>}
                {!isUploading && <p className="mt-3 text-xs font-black text-slate-600">成功 {uploadProgress.uploaded} 个 · 已存在 {uploadProgress.duplicates} 个 · 失败 {uploadProgress.failed} 个</p>}
                {uploadProgress.errors.length > 0 && <div className="mt-3 max-h-28 overflow-y-auto rounded-xl bg-red-50 px-3 py-2 text-[11px] font-bold leading-5 text-red-600">{uploadProgress.errors.map((message) => <p key={message}>{message}</p>)}</div>}
              </div>
            )}

            <button type="button" onClick={isUploading ? undefined : handleFilePick} disabled={isUploading} className="mt-5 flex w-full items-center justify-center gap-2 rounded-2xl bg-sky-500 py-3.5 text-sm font-black text-white shadow-sm hover:bg-sky-600 disabled:opacity-60">
              {isUploading ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />}
              {isUploading ? '上传及入库中，请勿关闭' : uploadProgress ? '继续选择视频' : '选择多个视频并上传'}
            </button>
            {uploadProgress && !isUploading && <button type="button" onClick={() => setIsUploadOpen(false)} className="mt-2 w-full rounded-2xl py-2.5 text-sm font-black text-slate-500 hover:bg-slate-100">完成</button>}
          </div>
        </div>
      )}

      {isFolderOpen && <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4" onMouseDown={() => setIsFolderOpen(false)}><div className="vl-modal w-full max-w-sm rounded-3xl border border-white/80 bg-white p-6 shadow-2xl" onMouseDown={(event) => event.stopPropagation()}><div className="flex items-center justify-between"><h2 className="text-xl font-black">新建文件夹</h2><button type="button" onClick={() => setIsFolderOpen(false)} className="rounded-xl p-2 text-slate-400 hover:bg-slate-100"><X className="size-5" /></button></div><input autoFocus value={newFolderDraft} onChange={(event) => setNewFolderDraft(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') void handleCreateFolder(); }} placeholder="例如：富贵牡丹挂画" className="mt-5 h-11 w-full rounded-2xl border border-slate-200 bg-slate-50 px-3 text-sm font-bold outline-none focus:border-sky-300 focus:bg-white" /><button type="button" onClick={() => void handleCreateFolder()} className="vl-primary-btn mt-4 w-full cursor-pointer rounded-2xl bg-slate-900 py-3 text-sm font-black text-white hover:bg-slate-800">创建文件夹</button></div></div>}

      {isCategoryModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4" onMouseDown={() => setIsCategoryModalOpen(false)}>
          <div className="vl-modal w-full max-w-md rounded-3xl border border-white/80 bg-white p-6 shadow-2xl" onMouseDown={(event) => event.stopPropagation()}>
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-lg font-black text-slate-900">管理款式类别</h2>
                <p className="mt-0.5 text-xs font-semibold text-slate-400">文件夹名称包含对应关键词时会自动归类</p>
              </div>
              <button type="button" onClick={() => setIsCategoryModalOpen(false)} className="rounded-xl p-2 text-slate-400 hover:bg-slate-100"><X className="size-5" /></button>
            </div>

            <div className="mt-4 space-y-3 rounded-2xl bg-slate-50 p-4">
              <div>
                <label className="block text-xs font-black text-slate-600">新类别名称</label>
                <input
                  autoFocus
                  value={newCategoryName}
                  disabled={isSavingCategory}
                  onChange={(event) => { setNewCategoryName(event.target.value); if (categoryError) setCategoryError(''); }}
                  onKeyDown={(event) => { if (event.key === 'Enter') void handleAddCategory(); }}
                  placeholder="例如：冰箱贴、香薰、屏风"
                  className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold outline-none focus:border-sky-400 disabled:opacity-60"
                />
              </div>
              <div>
                <label className="block text-xs font-black text-slate-600">额外匹配关键词（可选，空格或逗号分隔）</label>
                <input
                  value={newCategoryKeywords}
                  disabled={isSavingCategory}
                  onChange={(event) => setNewCategoryKeywords(event.target.value)}
                  onKeyDown={(event) => { if (event.key === 'Enter') void handleAddCategory(); }}
                  placeholder="默认自动匹配类别名称，可补充同义词"
                  className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold outline-none focus:border-sky-400 disabled:opacity-60"
                />
              </div>
              {categoryError && <p className="text-xs font-bold text-red-600">{categoryError}</p>}
              <button
                type="button"
                disabled={isSavingCategory}
                onClick={() => void handleAddCategory()}
                className="vl-primary-btn inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-slate-900 py-2.5 text-xs font-black text-white hover:bg-slate-800 disabled:opacity-50"
              >
                {isSavingCategory ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
                {isSavingCategory ? '正在保存' : '添加类别（全设备同步）'}
              </button>
            </div>

            <div className="mt-5">
              <div className="text-xs font-black text-slate-500">当前类别</div>
              <div className="mt-2 space-y-2 max-h-52 overflow-y-auto pr-1">
                {categories.map((category) => (
                  <div key={category.id} className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-white px-3 py-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className={cn('rounded-full border px-2 py-0.5 text-[11px] font-black', categoryBadgeTone(category.id))}>{category.name}</span>
                        {category.builtIn && <span className="text-[10px] font-bold text-slate-400">内置</span>}
                      </div>
                      <p className="mt-1 truncate text-[11px] font-medium text-slate-400">关键词：{category.keywords.join('、')}</p>
                    </div>
                    {!category.builtIn && (
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          disabled={renamingCategoryId !== null || deletingCategoryId !== null}
                          onClick={() => void handleRenameCategory(category)}
                          className="inline-flex size-7 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-sky-50 hover:text-sky-600 disabled:opacity-50"
                          title={`重命名类别“${category.name}”`}
                        >
                          {renamingCategoryId === category.id ? <Loader2 className="size-3.5 animate-spin" /> : <Pencil className="size-3.5" />}
                        </button>
                        <button
                          type="button"
                          disabled={deletingCategoryId !== null || renamingCategoryId !== null}
                          onClick={() => void handleDeleteCategory(category)}
                          className="inline-flex size-7 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-500 disabled:opacity-50"
                          title={`删除类别“${category.name}”`}
                        >
                          {deletingCategoryId === category.id ? <Loader2 className="size-3.5 animate-spin" /> : <Trash2 className="size-3.5" />}
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {renamingFolder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4" onMouseDown={closeRenameFolder}>
          <div className="w-full max-w-sm rounded-3xl border border-white/80 bg-white p-6 shadow-2xl" onMouseDown={(event) => event.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h2 className="text-xl font-black">重命名文件夹</h2>
              <button type="button" onClick={closeRenameFolder} disabled={isRenamingFolder} className="rounded-xl p-2 text-slate-400 hover:bg-slate-100 disabled:opacity-40"><X className="size-5" /></button>
            </div>
            <p className="mt-1 truncate text-xs font-semibold text-slate-400">当前名称：{renamingFolder}</p>
            <label htmlFor="video-library-rename-folder" className="mt-5 block text-sm font-black text-slate-600">新的文件夹名称</label>
            <input
              id="video-library-rename-folder"
              autoFocus
              value={renameFolderDraft}
              maxLength={80}
              disabled={isRenamingFolder}
              onChange={(event) => {
                setRenameFolderDraft(event.target.value);
                if (error) setError('');
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter') void handleRenameFolder();
                if (event.key === 'Escape') closeRenameFolder();
              }}
              placeholder="例如：富贵牡丹"
              className="mt-2 h-11 w-full rounded-2xl border border-slate-200 bg-slate-50 px-3 text-sm font-bold outline-none focus:border-sky-300 focus:bg-white disabled:opacity-60"
            />
            {error && <p className="mt-2 text-xs font-bold text-red-600">{error}</p>}
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" disabled={isRenamingFolder} onClick={closeRenameFolder} className="h-10 rounded-xl border border-slate-200 px-4 text-xs font-black text-slate-600 hover:bg-slate-50 disabled:opacity-40">取消</button>
              <button type="button" disabled={isRenamingFolder || !renameFolderDraft.trim() || renameFolderDraft.trim() === renamingFolder} onClick={() => void handleRenameFolder()} className="inline-flex h-10 items-center gap-2 rounded-xl bg-sky-500 px-4 text-xs font-black text-white hover:bg-sky-600 disabled:cursor-not-allowed disabled:bg-slate-300">
                {isRenamingFolder ? <Loader2 className="size-4 animate-spin" /> : <Pencil className="size-4" />}
                {isRenamingFolder ? '正在保存' : '保存名称'}
              </button>
            </div>
          </div>
        </div>
      )}

      {movingItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4" onMouseDown={() => !isMoving && setMovingItem(null)}>
          <div className="w-full max-w-md rounded-3xl border border-white/80 bg-white p-6 shadow-2xl" onMouseDown={(event) => event.stopPropagation()}>
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0">
                <h2 className="text-xl font-black text-slate-900">移动视频</h2>
                <p className="mt-1 truncate text-xs font-semibold text-slate-400">{movingItem.originalName}</p>
              </div>
              <button type="button" onClick={() => setMovingItem(null)} disabled={isMoving} className="rounded-xl p-2 text-slate-400 hover:bg-slate-100 disabled:opacity-40"><X className="size-5" /></button>
            </div>
            <div className="mt-4 rounded-2xl bg-slate-50 px-4 py-3 text-xs font-bold text-slate-500">
              当前文件夹：<span className="text-slate-800">{movingItem.folderName}</span>
            </div>
            <div className="mt-5 text-sm font-black text-slate-700">选择目标文件夹</div>
            {folders.some((folder) => folder !== movingItem.folderName) ? (
              <div className="mt-2 grid max-h-64 grid-cols-2 gap-2 overflow-y-auto pr-1">
                {folders.filter((folder) => folder !== movingItem.folderName).map((folder) => (
                  <button
                    key={folder}
                    type="button"
                    disabled={isMoving}
                    onClick={() => setMoveTargetFolder(folder)}
                    className={cn(
                      'flex min-h-14 items-center gap-2 rounded-2xl border px-3 py-2 text-left text-xs font-black transition-colors disabled:cursor-not-allowed',
                      moveTargetFolder === folder
                        ? 'border-sky-400 bg-sky-50 text-sky-700 ring-2 ring-sky-100'
                        : 'border-slate-200 bg-white text-slate-600 hover:border-sky-200 hover:bg-sky-50/50'
                    )}
                  >
                    <FolderOpen className="size-4 shrink-0" />
                    <span className="break-all">{folder}</span>
                  </button>
                ))}
              </div>
            ) : (
              <div className="mt-2 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-bold leading-5 text-amber-700">
                目前没有其他文件夹，请先新建一个文件夹。
              </div>
            )}
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" disabled={isMoving} onClick={() => setMovingItem(null)} className="h-10 rounded-xl border border-slate-200 px-4 text-xs font-black text-slate-600 hover:bg-slate-50 disabled:opacity-40">取消</button>
              <button
                type="button"
                disabled={isMoving || !moveTargetFolder || moveTargetFolder === movingItem.folderName}
                onClick={() => void handleMoveVideo()}
                className="inline-flex h-10 items-center gap-2 rounded-xl bg-sky-500 px-4 text-xs font-black text-white hover:bg-sky-600 disabled:cursor-not-allowed disabled:bg-slate-300"
              >
                {isMoving ? <Loader2 className="size-4 animate-spin" /> : <FolderInput className="size-4" />}
                {isMoving ? '正在移动' : '确认移动'}
              </button>
            </div>
          </div>
        </div>
      )}

      {selectedItem && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-3 sm:p-5"
          onMouseDown={() => setSelectedItem(null)}
        >
          <div
            className="w-full max-w-4xl rounded-3xl bg-white p-4 shadow-2xl sm:p-5"
            onMouseDown={(event) => event.stopPropagation()}
          >
            {/* Header: title, progress counter, checked count, close */}
            <div className="flex items-center justify-between gap-3 px-1 pb-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="truncate text-base font-black text-slate-900 sm:text-lg">{selectedItem.originalName}</h2>
                  {selectedItemIndex >= 0 && (
                    <span className="inline-flex shrink-0 items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-black text-slate-600 tabular-nums">
                      第 {selectedItemIndex + 1} / {previewItems.length} 条
                    </span>
                  )}
                  {checkedVideoIds.size > 0 && (
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-black text-emerald-700 tabular-nums">
                      <CheckCircle2 className="size-3.5" />
                      已勾选 {checkedVideoIds.size} 条
                    </span>
                  )}
                </div>
                <p className="mt-0.5 truncate text-xs font-semibold text-slate-400">
                  {selectedItem.folderName} · {formatVideoLibrarySize(selectedItem.fileSize)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedItem(null)}
                title="关闭预览 (Esc)"
                aria-label="关闭预览"
                className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="size-5" />
              </button>
            </div>

            {/* Video stage with prev / next navigation */}
            <div className="relative flex items-center justify-center rounded-2xl bg-black">
              <video
                key={selectedItem.id}
                ref={previewVideoRef}
                src={selectedItem.streamUrl}
                poster={selectedItem.thumbnailUrl}
                controls
                autoPlay
                playsInline
                preload="auto"
                onError={(event) => {
                  const el = event.currentTarget;
                  const fallback = `/api/video-library/videos/${selectedItem.id}/file?preview=1`;
                  if (el.dataset.fallbackApplied === '1' || !/^https?:\/\//i.test(selectedItem.streamUrl)) return;
                  el.dataset.fallbackApplied = '1';
                  el.src = fallback;
                  el.load();
                }}
                className="max-h-[60vh] w-full rounded-2xl bg-black"
              />

              {checkedVideoIds.has(selectedItem.id) && (
                <span className="pointer-events-none absolute left-3 top-3 inline-flex items-center gap-1 rounded-full bg-emerald-500/95 px-2.5 py-1 text-xs font-black text-white shadow-md">
                  <Check className="size-3.5" />
                  已勾选留用
                </span>
              )}

              <button
                type="button"
                disabled={!prevPreviewItem}
                onClick={() => prevPreviewItem && openVideoPreview(prevPreviewItem)}
                title="上一条 (←)"
                aria-label="上一条视频"
                className="absolute left-2.5 top-1/2 -translate-y-1/2 inline-flex size-10 items-center justify-center rounded-full bg-slate-950/55 text-white backdrop-blur-sm transition-colors hover:bg-slate-950/80 disabled:pointer-events-none disabled:opacity-20 sm:left-3 sm:size-11"
              >
                <ChevronLeft className="size-6" />
              </button>
              <button
                type="button"
                disabled={!nextPreviewItem}
                onClick={() => nextPreviewItem && openVideoPreview(nextPreviewItem)}
                title="下一条 (→)"
                aria-label="下一条视频"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 inline-flex size-10 items-center justify-center rounded-full bg-slate-950/55 text-white backdrop-blur-sm transition-colors hover:bg-slate-950/80 disabled:pointer-events-none disabled:opacity-20 sm:right-3 sm:size-11"
              >
                <ChevronRight className="size-6" />
              </button>
            </div>

            {/* Screening triage bar */}
            <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleToggleCheckInPreview(selectedItem)}
                  className={cn(
                    'inline-flex h-10 items-center gap-1.5 rounded-2xl px-4 text-sm font-black transition-colors',
                    checkedVideoIds.has(selectedItem.id)
                      ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                      : 'bg-slate-900 text-white hover:bg-slate-800',
                  )}
                >
                  <Check className="size-4" />
                  {checkedVideoIds.has(selectedItem.id) ? '已勾选留用' : '勾选留用'}
                  <span className="ml-0.5 text-[11px] font-bold opacity-70">C</span>
                </button>

                <label className="inline-flex cursor-pointer select-none items-center gap-1.5 rounded-xl px-2 py-1.5 text-xs font-bold text-slate-500 hover:bg-slate-50 hover:text-slate-700">
                  <input
                    type="checkbox"
                    checked={autoAdvanceOnCheck}
                    onChange={toggleAutoAdvanceOnCheck}
                    className="size-3.5 rounded border-slate-300 accent-emerald-600"
                  />
                  勾选后自动下一条
                </label>

                {selectedFolder && (
                  <button
                    type="button"
                    disabled={isChangingShotRole}
                    onClick={() => {
                      const nextShotRole: 0 | 1 = Number(selectedItem.shotRole) === 1 ? 0 : 1;
                      void handleSetShotRole([selectedItem], nextShotRole, { advancePreviewTo: nextPreviewItem || prevPreviewItem });
                    }}
                    className={cn(
                      'inline-flex h-10 items-center gap-1.5 rounded-2xl border px-3.5 text-xs font-black transition-colors disabled:opacity-50',
                      Number(selectedItem.shotRole) === 1
                        ? 'border-amber-300 bg-amber-50 text-amber-700 hover:bg-amber-100'
                        : 'border-slate-200 bg-white text-slate-700 hover:border-amber-200 hover:bg-amber-50/60 hover:text-amber-700',
                    )}
                  >
                    <Film className="size-3.5" />
                    {Number(selectedItem.shotRole) === 1 ? '移回普通素材' : '设为镜头一'}
                    <span className="text-[11px] font-bold opacity-60">1</span>
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={isDeleting || isDownloadBusy}
                  onClick={() => void handleDeleteSelected([selectedItem], { advancePreviewTo: nextPreviewItem || prevPreviewItem })}
                  className="inline-flex h-10 items-center gap-1.5 rounded-2xl border border-red-200 bg-red-50 px-3.5 text-xs font-black text-red-600 transition-colors hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isDeleting ? <Loader2 className="size-3.5 animate-spin" /> : <Trash2 className="size-3.5" />}
                  删除
                  <span className="text-[11px] font-bold opacity-65">Del</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleSingleVideoDownload(selectedItem, { keepPreviewOpen: true })}
                  disabled={isDeleting}
                  className="inline-flex h-10 items-center gap-1.5 rounded-2xl border border-slate-200 bg-white px-3.5 text-xs font-black text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-wait disabled:opacity-60"
                >
                  <Download className="size-3.5" />
                  下载
                </button>
              </div>
            </div>

            {/* Note row + keyboard shortcut hints */}
            <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
              <input
                key={`note-${selectedItem.id}`}
                defaultValue={selectedItem.note}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.stopPropagation();
                    void handleSaveNote(selectedItem, event.currentTarget.value);
                  }
                }}
                placeholder="输入备注后按回车保存"
                className="h-10 min-w-0 flex-1 rounded-2xl border border-slate-200 bg-slate-50 px-3 text-sm font-semibold outline-none focus:border-sky-300 focus:bg-white"
              />
              <div className="hidden shrink-0 items-center gap-2 text-[11px] font-semibold text-slate-400 lg:flex">
                <span>←/→ 切片</span>
                <span>·</span>
                <span>空格 播放/暂停</span>
                <span>·</span>
                <span>C 勾选</span>
                <span>·</span>
                <span>Del 删除</span>
                <span>·</span>
                <span>Esc 关闭</span>
              </div>
            </div>
          </div>
        </div>
      )}
      </main>
    </div>
  );
}
