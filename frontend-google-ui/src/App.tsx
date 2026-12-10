/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Component, useCallback, useEffect, useLayoutEffect, useRef, useState, type ErrorInfo, type ReactNode } from 'react';
import './components/workbench-ice.css';
import { installUsageTelemetry } from './lib/usageTelemetry';
import LoginPage from './pages/LoginPage';
import HomePage from './pages/HomePage';
import VoiceCloningPage from './pages/VoiceCloningPage';
import CreativeCreationPage from './pages/CreativeCreationPage';
import CreativeSelectPage from './pages/CreativeSelectPage';
import CopywritingPage from './pages/CopywritingPage';
import ClipExtractionPage from './pages/ClipExtractionPage';
import VoiceTransferPage from './pages/VoiceTransferPage';
import CopyTransferPage from './pages/CopyTransferPage';
import type { IncomingCreativeClip } from './lib/clipCreative';
import DouyinDownloaderPage from './pages/DouyinDownloaderPage';
import UsageStatsPage from './pages/UsageStatsPage';
import ImageGenerationPage from './pages/ImageGenerationPage';
import ModelLearningPage from './pages/ModelLearningPage';
import UniversalExtractorPage from './pages/UniversalExtractorPage';
import CreativeFeedingPage from './pages/CreativeFeedingPage';
import TeamTimelinePage from './pages/TeamTimelinePage';
import VideoLibraryPage from './pages/VideoLibraryPage';
import { getAuthStatus, loginWithPassword, logout } from './lib/auth';
import { invalidateVideoLibraryCache } from './lib/videoLibraryViewCache';
import type { ModuleId } from './components/ModuleQuickNav';
import type { CreativeTaskDestination } from './lib/taskCapsuleNavigation';
import GlobalTaskCapsule from './components/GlobalTaskCapsule';

type CreativeSubPage = 'creative-video' | 'creative-clip' | 'creative-copy' | 'creative-voice-transfer' | 'creative-copy-transfer';
type Page = 'login' | 'home' | 'universal' | CreativeSubPage | ModuleId;

const CREATIVE_SUB_PAGES: ReadonlySet<CreativeSubPage> = new Set([
  'creative-video',
  'creative-clip',
  'creative-copy',
  'creative-voice-transfer',
  'creative-copy-transfer',
]);

const AUTHENTICATED_PAGES: ReadonlySet<Exclude<Page, 'login'>> = new Set([
  'home',
  'universal',
  'voice',
  'creative',
  'creative-video',
  'creative-clip',
  'creative-copy',
  'creative-voice-transfer',
  'creative-copy-transfer',
  'douyin',
  'collection',
  'image',
  'learning',
  'feeding',
  'timeline',
  'video-library',
]);

function isCreativeSubPage(page: Page): page is CreativeSubPage {
  return CREATIVE_SUB_PAGES.has(page as CreativeSubPage);
}

function readPageFromHash(): Exclude<Page, 'login'> {
  if (typeof window === 'undefined') return 'home';
  const raw = window.location.hash.replace(/^#\/?/, '').trim();
  if (AUTHENTICATED_PAGES.has(raw as Exclude<Page, 'login'>)) {
    return raw as Exclude<Page, 'login'>;
  }
  return 'home';
}

function writePageToHash(page: Exclude<Page, 'login'>, replace = false) {
  if (typeof window === 'undefined') return;
  const nextHash = `#/${page}`;
  if (window.location.hash === nextHash) return;
  if (replace) {
    window.history.replaceState(null, '', nextHash);
  } else {
    window.history.pushState(null, '', nextHash);
  }
}

class AppErrorBoundary extends Component<{ children: ReactNode }, { hasError: boolean }> {
  state = { hasError: false };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[app] page render failed', error, info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="grid min-h-screen place-items-center bg-slate-200 p-6">
          <div className="w-full max-w-md rounded-3xl border border-white/80 bg-white p-8 text-center shadow-xl">
            <div className="text-lg font-black text-slate-900">页面暂时没有正常显示</div>
            <div className="mt-2 text-sm leading-6 text-slate-500">任务数据仍会尽量保留。重新加载后可以继续查看历史记录。</div>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-6 inline-flex h-10 items-center justify-center rounded-full bg-slate-900 px-5 text-sm font-bold text-white transition-colors hover:bg-slate-700"
            >
              重新加载页面
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  const [currentPage, setCurrentPage] = useState<Page>('login');
  const [creativeTaskDestination, setCreativeTaskDestination] = useState<CreativeTaskDestination | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  useEffect(() => {
    if (authChecked && currentPage !== 'login') {
      installUsageTelemetry();
      window.dispatchEvent(new Event('usage-route-change'));
    }
  }, [authChecked, currentPage]);
  const [incomingCreativeClip, setIncomingCreativeClip] = useState<IncomingCreativeClip | null>(null);
  const [mountedCreativePages, setMountedCreativePages] = useState<CreativeSubPage[]>([]);
  const creativePaneRefs = useRef<Partial<Record<CreativeSubPage, HTMLDivElement | null>>>({});
  const focusCreativeNav = useRef(false);

  const ensureCreativeMounted = useCallback((page: Page) => {
    if (!isCreativeSubPage(page)) return;
    setMountedCreativePages((previous) => (previous.includes(page) ? previous : [...previous, page]));
  }, []);

  const navigateTo = useCallback((page: Exclude<Page, 'login'>, options?: { replace?: boolean }) => {
    focusCreativeNav.current = isCreativeSubPage(page) &&
      Boolean(document.activeElement?.closest('.workbench-ice-subnav'));
    ensureCreativeMounted(page);
    setCurrentPage(page);
    writePageToHash(page, Boolean(options?.replace));
  }, [ensureCreativeMounted]);

  useLayoutEffect(() => {
    if (!focusCreativeNav.current || !isCreativeSubPage(currentPage)) return;
    focusCreativeNav.current = false;
    creativePaneRefs.current[currentPage]
      ?.querySelector<HTMLButtonElement>('.workbench-ice-subnav [aria-current="page"]')
      ?.focus({ preventScroll: true });
  }, [currentPage]);

  useEffect(() => {
    let cancelled = false;

    async function checkAuth() {
      try {
        const authenticated = await getAuthStatus();
        if (!cancelled) {
          if (authenticated) {
            const initialPage = readPageFromHash();
            ensureCreativeMounted(initialPage);
            setCurrentPage(initialPage);
            writePageToHash(initialPage, true);
          } else {
            setCurrentPage('login');
          }
        }
      } catch {
        if (!cancelled) {
          setCurrentPage('login');
        }
      } finally {
        if (!cancelled) {
          setAuthChecked(true);
        }
      }
    }

    checkAuth();

    return () => {
      cancelled = true;
    };
  }, [ensureCreativeMounted]);

  useEffect(() => {
    if (!authChecked || currentPage === 'login') return;
    const syncFromHash = () => {
      const target = readPageFromHash();
      ensureCreativeMounted(target);
      setCurrentPage(target);
    };
    window.addEventListener('hashchange', syncFromHash);
    window.addEventListener('popstate', syncFromHash);
    return () => {
      window.removeEventListener('hashchange', syncFromHash);
      window.removeEventListener('popstate', syncFromHash);
    };
  }, [authChecked, currentPage === 'login', ensureCreativeMounted]);

  // 保活的子标签切到后台隐藏时，暂停其中正在播放的音视频，避免后台串音。
  useEffect(() => {
    for (const subPage of mountedCreativePages) {
      if (subPage === currentPage) continue;
      const container = creativePaneRefs.current[subPage];
      if (!container) continue;
      container.querySelectorAll('audio, video').forEach((media) => {
        const el = media as HTMLMediaElement;
        if (!el.paused) el.pause();
      });
    }
  }, [currentPage, mountedCreativePages]);

  const handleLogin = async (password: string) => {
    const result = await loginWithPassword(password);
    if (result.ok) {
      invalidateVideoLibraryCache();
      navigateTo(readPageFromHash(), { replace: true });
    }
    return result;
  };

  const handleNavigate = (page: Exclude<Page, 'login'>) => {
    navigateTo(page);
  };

  const handleBackToHome = () => {
    navigateTo('home');
  };

  const handleBackToCreative = () => {
    navigateTo('creative');
  };

  const handleBackToDouyin = () => {
    navigateTo('douyin');
  };

  const handleLogout = async () => {
    invalidateVideoLibraryCache();
    await logout();
    setMountedCreativePages([]);
    setIncomingCreativeClip(null);
    setCreativeTaskDestination(null);
    setCurrentPage('login');
    writePageToHash('home', true);
  };

  if (!authChecked) {
    return <div className="min-h-screen bg-background" />;
  }

  return (
    <AppErrorBoundary>
    <div className="min-h-screen font-sans text-slate-900">
      {currentPage === 'login' && <LoginPage onLogin={handleLogin} />}
      {currentPage === 'home' && (
        <HomePage 
          onNavigate={handleNavigate} 
          onLogout={handleLogout} 
        />
      )}
      {currentPage === 'voice' && (
        <VoiceCloningPage
          onBack={handleBackToHome}
          onNavigate={handleNavigate}
        />
      )}
      {currentPage === 'creative' && (
        <CreativeSelectPage
          onBack={handleBackToHome}
          onNavigate={handleNavigate}
          onSelectVideo={() => navigateTo('creative-video')}
          onSelectClip={() => navigateTo('creative-clip')}
          onSelectCopy={() => navigateTo('creative-copy')}
          onSelectVoiceTransfer={() => navigateTo('creative-voice-transfer')}
          onSelectCopyTransfer={() => navigateTo('creative-copy-transfer')}
        />
      )}
      {mountedCreativePages.includes('creative-video') && (
        <div
          ref={(el) => { creativePaneRefs.current['creative-video'] = el; }}
          hidden={currentPage !== 'creative-video'}
          aria-hidden={currentPage !== 'creative-video'}
        >
          <CreativeCreationPage
            onBack={handleBackToCreative}
            onNavigate={handleNavigate}
            onSwitchToClip={() => navigateTo('creative-clip')}
            onSwitchToCopy={() => navigateTo('creative-copy')}
            onSwitchToVoiceTransfer={() => navigateTo('creative-voice-transfer')}
            onSwitchToCopyTransfer={() => navigateTo('creative-copy-transfer')}
            taskDestination={creativeTaskDestination}
            incomingClip={incomingCreativeClip}
            onIncomingClipConsumed={() => setIncomingCreativeClip(null)}
          />
        </div>
      )}
      {mountedCreativePages.includes('creative-clip') && (
        <div
          ref={(el) => { creativePaneRefs.current['creative-clip'] = el; }}
          hidden={currentPage !== 'creative-clip'}
          aria-hidden={currentPage !== 'creative-clip'}
        >
          <ClipExtractionPage
            onBack={handleBackToCreative}
            onNavigate={handleNavigate}
            onSwitchToVideo={() => navigateTo('creative-video')}
            onSwitchToCopy={() => navigateTo('creative-copy')}
            onSwitchToVoiceTransfer={() => navigateTo('creative-voice-transfer')}
            onSwitchToCopyTransfer={() => navigateTo('creative-copy-transfer')}
            onUseInCreative={(clip, mode) => {
              setIncomingCreativeClip({ ...clip, mode, token: Date.now() });
              navigateTo('creative-video');
            }}
          />
        </div>
      )}
      {mountedCreativePages.includes('creative-copy') && (
        <div
          ref={(el) => { creativePaneRefs.current['creative-copy'] = el; }}
          hidden={currentPage !== 'creative-copy'}
          aria-hidden={currentPage !== 'creative-copy'}
        >
          <CopywritingPage
            onBack={handleBackToCreative}
            onNavigate={handleNavigate}
            onSwitchToVideo={() => navigateTo('creative-video')}
            onSwitchToClip={() => navigateTo('creative-clip')}
            onSwitchToVoiceTransfer={() => navigateTo('creative-voice-transfer')}
            onSwitchToCopyTransfer={() => navigateTo('creative-copy-transfer')}
          />
        </div>
      )}
      {mountedCreativePages.includes('creative-voice-transfer') && (
        <div
          ref={(el) => { creativePaneRefs.current['creative-voice-transfer'] = el; }}
          hidden={currentPage !== 'creative-voice-transfer'}
          aria-hidden={currentPage !== 'creative-voice-transfer'}
        >
          <VoiceTransferPage
            onBack={handleBackToCreative}
            onNavigate={handleNavigate}
            onSwitchToVideo={() => navigateTo('creative-video')}
            onSwitchToClip={() => navigateTo('creative-clip')}
            onSwitchToCopy={() => navigateTo('creative-copy')}
            onSwitchToCopyTransfer={() => navigateTo('creative-copy-transfer')}
          />
        </div>
      )}
      {mountedCreativePages.includes('creative-copy-transfer') && (
        <div
          ref={(el) => { creativePaneRefs.current['creative-copy-transfer'] = el; }}
          hidden={currentPage !== 'creative-copy-transfer'}
          aria-hidden={currentPage !== 'creative-copy-transfer'}
        >
          <CopyTransferPage
            onBack={handleBackToCreative}
            onNavigate={handleNavigate}
            onSwitchToVideo={() => navigateTo('creative-video')}
            onSwitchToClip={() => navigateTo('creative-clip')}
            onSwitchToCopy={() => navigateTo('creative-copy')}
            onSwitchToVoiceTransfer={() => navigateTo('creative-voice-transfer')}
          />
        </div>
      )}
      {currentPage === 'douyin' && (
        <DouyinDownloaderPage
          onBack={handleBackToHome}
          onNavigate={handleNavigate}
        />
      )}
      {currentPage === 'collection' && (
        <UsageStatsPage
          onBack={handleBackToHome}
          onNavigate={handleNavigate}
        />
      )}
      {currentPage === 'image' && (
        <ImageGenerationPage
          onBack={handleBackToHome}
          onNavigate={handleNavigate}
        />
      )}
      {currentPage === 'learning' && <ModelLearningPage onBack={handleBackToHome} onNavigate={handleNavigate} />}
      {currentPage === 'feeding' && (
        <CreativeFeedingPage
          onBack={handleBackToHome}
          onNavigate={handleNavigate}
        />
      )}
      {currentPage === 'timeline' && (
        <TeamTimelinePage onBack={handleBackToHome} onNavigate={handleNavigate} />
      )}
      {currentPage === 'video-library' && (
        <VideoLibraryPage onBack={handleBackToHome} onNavigate={handleNavigate} />
      )}
      {currentPage === 'universal' && (
        <UniversalExtractorPage
          onBack={handleBackToDouyin}
          onNavigate={handleNavigate}
        />
      )}
      {authChecked && currentPage !== 'login' && (
        <GlobalTaskCapsule
          currentPage={currentPage}
          onNavigate={(page, destination) => {
            if (destination) setCreativeTaskDestination({ ...destination });
            navigateTo(page);
          }}
        />
      )}
    </div>
    </AppErrorBoundary>
  );
}
