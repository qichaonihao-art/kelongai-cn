import { AudioLines, FileAudio, FileText, Scissors, Video } from 'lucide-react';
import { motion } from 'motion/react';
import ModuleQuickNav, { type ModuleId } from '@/src/components/ModuleQuickNav';
import HomeBackButton from '@/src/components/HomeBackButton';
import { BorderBeam } from '@/src/components/LightBeamEffects';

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
  { id: 'video' as const, title: '视频创作', icon: Video, surface: 'border-[#b6d2be] bg-[#dcecdf] hover:bg-[#d3e7d8]', iconColor: 'bg-[#add2b8] text-[#1d5033]', titleColor: 'text-[#214a32]', beamFrom: '#2d7a4f', beamTo: '#7cc49b' },
  { id: 'clip' as const, title: '镜头截取', icon: Scissors, surface: 'border-[#b8d3e2] bg-[#dfedf5] hover:bg-[#d5e7f1]', iconColor: 'bg-[#b4d5e6] text-[#275872]', titleColor: 'text-[#2c5267]', beamFrom: '#2c6d8e', beamTo: '#7ab6d6' },
  { id: 'copy' as const, title: '文案创作', icon: FileText, surface: 'border-[#ddcbb1] bg-[#f2e8d8] hover:bg-[#ecdfcc]', iconColor: 'bg-[#dfc69f] text-[#674624]', titleColor: 'text-[#62472d]', beamFrom: '#a97437', beamTo: '#e0b882' },
  { id: 'voice-transfer' as const, title: '音色转移', icon: AudioLines, surface: 'border-[#cfc1df] bg-[#ece5f4] hover:bg-[#e5daef]', iconColor: 'bg-[#cdb9df] text-[#50396d]', titleColor: 'text-[#55436a]', beamFrom: '#6d4c93', beamTo: '#b596d6' },
  { id: 'copy-transfer' as const, title: '文案转移', icon: FileAudio, surface: 'border-[#b1d3ca] bg-[#dceee9] hover:bg-[#d1e7e0]', iconColor: 'bg-[#afd8cb] text-[#235d4e]', titleColor: 'text-[#25594d]', beamFrom: '#247a63', beamTo: '#6ec4ad' },
];

export default function CreativeSelectPage({
  onBack, onNavigate, onSelectVideo, onSelectClip, onSelectCopy, onSelectVoiceTransfer, onSelectCopyTransfer,
}: CreativeSelectPageProps) {
  const actions = {
    video: onSelectVideo,
    clip: onSelectClip,
    copy: onSelectCopy,
    'voice-transfer': onSelectVoiceTransfer,
    'copy-transfer': onSelectCopyTransfer,
  };

  return (
    <div className="min-h-screen bg-[#f7f8f6] text-[#253630]">
      <header className="sticky top-0 z-30 flex min-h-14 shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 bg-white/90 px-4 py-2 backdrop-blur-md md:px-6">
        <div className="flex min-w-0 flex-wrap items-center gap-2.5">
          <HomeBackButton onClick={onBack} />
          <ModuleQuickNav current="creative" onNavigate={onNavigate} />
        </div>
      </header>

      <main className="mx-auto w-full max-w-[58rem] px-4 pb-20 pt-14 sm:px-6 sm:pt-20 lg:pt-24">
        <motion.h1
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35, ease: 'easeOut' }}
          className="mb-8 border-b border-[#dbe4df] pb-5 text-[29px] font-semibold tracking-[-0.025em] text-[#213d34] sm:mb-9 sm:text-[32px]"
        >
          创意创作
        </motion.h1>
        <motion.div
          className="grid gap-3.5 sm:grid-cols-6"
          initial="hidden"
          animate="visible"
          variants={{
            hidden: { opacity: 0 },
            visible: {
              opacity: 1,
              transition: { staggerChildren: 0.08, delayChildren: 0.1 },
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
                variants={{
                  hidden: { opacity: 0, y: 44, scale: 0.92, filter: 'blur(10px)' },
                  visible: {
                    opacity: 1,
                    y: 0,
                    scale: 1,
                    filter: 'blur(0px)',
                    transition: { type: 'spring', stiffness: 100, damping: 18, mass: 0.8 },
                  },
                }}
                whileHover={{
                  y: -6,
                  scale: 1.02,
                  transition: { type: 'spring', stiffness: 300, damping: 20 },
                }}
                whileTap={{ scale: 0.985 }}
                className={`group relative overflow-hidden flex min-h-[152px] flex-col items-start justify-between rounded-[14px] border p-5 text-left shadow-[0_8px_18px_-14px_rgba(29,57,48,0.35)] transition-[background-color,box-shadow] duration-200 hover:shadow-[0_16px_28px_-18px_rgba(29,57,48,0.35)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3d8660] focus-visible:ring-offset-2 sm:min-h-[164px] sm:p-6 ${index < 3 ? 'sm:col-span-2' : 'sm:col-span-3'} ${tool.surface}`}
              >
                <BorderBeam
                  trigger="hover"
                  colorFrom={tool.beamFrom}
                  colorTo={tool.beamTo}
                  borderWidth={1.75}
                  duration={3}
                />
                <span className={`flex size-11 items-center justify-center rounded-[11px] ${tool.iconColor}`}><Icon className="size-[21px]" strokeWidth={1.75} /></span>
                <span className={`text-[18px] font-semibold tracking-[-0.018em] ${tool.titleColor}`}>{tool.title}</span>
              </motion.button>
            );
          })}
        </motion.div>
      </main>
    </div>
  );
}
