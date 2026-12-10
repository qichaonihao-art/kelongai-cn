import { BorderBeam } from '@/src/components/LightBeamEffects';
import { AudioLines, FileAudio, FileText, Scissors, Video } from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import ModuleQuickNav, { type ModuleId } from '@/src/components/ModuleQuickNav';
import HomeBackButton from '@/src/components/HomeBackButton';

interface CreativeSelectPageProps {
  onBack: () => void;
  onNavigate: (page: ModuleId) => void;
  onSelectVideo: () => void;
  onSelectClip: () => void;
  onSelectCopy: () => void;
  onSelectVoiceTransfer?: () => void;
  onSelectCopyTransfer?: () => void;
}

const tools = [
  { id: 'video' as const, title: '视频创作', icon: Video },
  { id: 'clip' as const, title: '镜头截取', icon: Scissors },
  { id: 'copy' as const, title: '文案创作', icon: FileText },
  { id: 'voice-transfer' as const, title: '音色转移', icon: AudioLines },
  { id: 'copy-transfer' as const, title: '文案转移', icon: FileAudio },
];

export default function CreativeSelectPage({
  onBack, onNavigate, onSelectVideo, onSelectClip, onSelectCopy, onSelectVoiceTransfer, onSelectCopyTransfer,
}: CreativeSelectPageProps) {
  const reduceMotion = useReducedMotion();
  const actions = {
    video: onSelectVideo,
    clip: onSelectClip,
    copy: onSelectCopy,
    'voice-transfer': onSelectVoiceTransfer,
    'copy-transfer': onSelectCopyTransfer,
  };

  return (
    <div className="workbench-ice workbench-ice--entry min-h-screen bg-[#f7f8f6] text-[#253630]">
      <header className="workbench-ice-bar sticky top-0 z-30 flex min-h-14 shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 bg-white/90 px-4 py-2 backdrop-blur-md md:px-6">
        <div className="flex min-w-0 flex-wrap items-center gap-2.5">
          <HomeBackButton onClick={onBack} />
          <ModuleQuickNav current="creative" onNavigate={onNavigate} />
        </div>
      </header>

      <main className="mx-auto w-full max-w-[58rem] px-4 pb-20 pt-14 sm:px-6 sm:pt-20 lg:pt-24">
        <motion.h1
          initial={reduceMotion ? false : { opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35, ease: 'easeOut' }}
          className="workbench-ice-entry-title mb-8 border-b border-[#dbe4df] pb-5 text-[29px] font-semibold tracking-[-0.025em] text-[#213d34] sm:mb-9 sm:text-[32px]"
        >
          创意创作
        </motion.h1>
        <motion.div
          className="grid gap-3.5 sm:grid-cols-6"
          initial={reduceMotion ? false : "hidden"}
          animate="visible"
          variants={{
            hidden: { opacity: 0 },
            visible: {
              opacity: 1,
              transition: { staggerChildren: 0.045 },
            },
          }}
        >
          {tools.map((tool, index) => {
            const Icon = tool.icon;
            return (
              <motion.button
                key={tool.id}
                type="button"
                onClick={actions[tool.id]}
                disabled={!actions[tool.id]}
                variants={{
                  hidden: { opacity: 0, y: 8 },
                  visible: {
                    opacity: 1,
                    y: 0,
                    transition: { type: 'spring', stiffness: 100, damping: 18, mass: 0.8 },
                  },
                }}
                whileHover={reduceMotion ? undefined : {
                  y: -3,
                  transition: { type: 'spring', stiffness: 300, damping: 20 },
                }}
                whileTap={reduceMotion ? undefined : { scale: 0.99 }}
                className={`workbench-ice-entry-card group relative overflow-hidden flex min-h-[152px] flex-col items-start justify-between rounded-[14px] border p-5 text-left shadow-[0_8px_18px_-14px_rgba(29,57,48,0.35)] transition-[background-color,box-shadow] duration-200 hover:shadow-[0_16px_28px_-18px_rgba(29,57,48,0.35)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 sm:min-h-[164px] sm:p-6 ${index < 3 ? 'sm:col-span-2' : 'sm:col-span-3'} `}
              >
                <BorderBeam colorFrom="#9d60db" colorTo="#48bcb5" borderWidth={1.5} duration={3.1} />
                <span className="workbench-ice-icon flex size-11 items-center justify-center rounded-[11px]"><Icon className="size-[21px]" strokeWidth={1.75} /></span>
                <span className="text-lg font-semibold tracking-tight">{tool.title}</span>
              </motion.button>
            );
          })}
        </motion.div>
      </main>
    </div>
  );
}
