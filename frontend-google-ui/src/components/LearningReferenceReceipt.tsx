export type LearningReceipt = {
  id: string; taskId: string; module: string; stage: string; createdAt: string;
  status: string; selectionStatus: string; recorded?: boolean;
  references: { kind: string; id: string; title: string; referenceType: string; excerpt?: string; version?: string }[];
};
const modules: Record<string, string> = { copywriting: '文案创作', copy_transfer: '文案转移' };
const kinds: Record<string, string> = { example: '产品表达', writing: '通用写法', avoid: '去AI味偏好', cross_category: '跨品类思路' };
export default function LearningReferenceReceipt({ receipt }: { receipt?: LearningReceipt }) {
  if (!receipt) return null;
  const sent = receipt.status === 'sent';
  const refs = receipt.references || [];
  return (
    <details className="learning-reference-receipt mt-2 rounded-lg border border-violet-100 bg-violet-50/40 px-3 py-2 text-xs leading-6 text-slate-600">
      <summary className="cursor-pointer font-medium text-violet-800">
        {sent && refs.length ? `本次已发送 ${refs.length} 项学习参考` : !sent ? '本次参考发送结果未确认' : receipt.selectionStatus === 'no_match' ? '本次未匹配到学习参考' : receipt.selectionStatus === 'tracking_unavailable' ? '本次学习参考记录不可用' : '本次无已启用的学习参考'}
      </summary>
      <p>仅说明参考随请求发送，不代表模型采纳或效果提升。</p>
      {receipt.recorded === false && <p className="text-amber-700">发送时记录后台不可用，稍后可刷新学习页核对是否已同步。</p>}
      {refs.map((ref, i) => <div key={`${ref.kind}-${ref.id}-${i}`} className="mt-1 border-t border-violet-100 pt-1"><p>{kinds[ref.referenceType] || ref.referenceType} · {ref.title}</p><p className="whitespace-pre-wrap">参考摘录：{ref.excerpt}</p><p className="break-all text-[10px] text-slate-400">记录 {ref.id} · 版本 {ref.version || '未记录'}</p></div>)}
      <p className="break-all text-[10px] text-slate-400">{modules[receipt.module] || receipt.module} · 任务 {receipt.taskId} · {receipt.stage} · {receipt.createdAt ? new Date(receipt.createdAt).toLocaleString('zh-CN') : ''}</p>
    </details>
  );
}
