import type { AgentEvent } from '@shared/agent';

/** 主进程 → 渲染进程事件总线（同步广播，监听器异常隔离）。 */
export interface AgentEventBus {
  emit(event: AgentEvent): void;
  subscribe(listener: (event: AgentEvent) => void): () => void;
}

export function createAgentEventBus(): AgentEventBus {
  const listeners = new Set<(event: AgentEvent) => void>();
  return {
    emit(event) {
      for (const listener of [...listeners]) {
        try {
          listener(event);
        } catch {
          // 监听器异常不影响运行时状态机。
        }
      }
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}