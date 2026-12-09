export class ModelLearningRequestError extends Error {
  constructor(message: string, readonly responseConfirmed: boolean) {
    super(message);
  }
}

export async function requestModelLearning<T>(url: string, body?: unknown): Promise<T> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);
  try {
    const response = await fetch(url, {
      credentials: 'include',
      signal: controller.signal,
      cache: 'no-store',
      ...(body !== undefined ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
    });
    const result: unknown = await response.json().catch(() => null);
    const statusLabel = `HTTP ${response.status}`;
    if (response.status === 401 || response.status === 403) {
      throw new ModelLearningRequestError(`登录已失效或没有访问权限（${statusLabel}），请重新登录后再试`, false);
    }
    if (!result || typeof result !== 'object' || Array.isArray(result)) {
      const reason = [502, 503, 504].includes(response.status)
        ? '网关或后台暂未返回有效结果'
        : '学习接口返回了非 JSON 响应';
      throw new ModelLearningRequestError(`${reason}（${statusLabel}）`, false);
    }
    if (!response.ok) {
      const reason = 'error' in result && typeof result.error === 'string' ? result.error : `学习记录操作失败（${statusLabel}）`;
      throw new ModelLearningRequestError(reason, response.status < 500);
    }
    return result as T;
  } catch (error) {
    if (error instanceof ModelLearningRequestError) throw error;
    const message = controller.signal.aborted ? '学习接口响应超时' : '与学习服务的连接中断';
    throw new ModelLearningRequestError(message, false);
  } finally {
    clearTimeout(timeout);
  }
}
