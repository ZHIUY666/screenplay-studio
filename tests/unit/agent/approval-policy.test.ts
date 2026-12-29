import { describe, expect, it } from 'vitest';
import {
  isCancelledDecision,
  requiresApproval,
  resolveEffectiveRisk,
} from '@core/agent/approval-policy';
import type { AgentToolRisk } from '@shared/agent';

describe('审批策略（approval-policy）', () => {
  it('read 风险自动执行，无需人工批准', () => {
    expect(requiresApproval('read')).toBe(false);
  });

  it('write / destructive / export 都必须逐次人工批准', () => {
    const risks: AgentToolRisk[] = ['write', 'destructive', 'export'];
    for (const risk of risks) {
      expect(requiresApproval(risk), `${risk} 应需要批准`).toBe(true);
    }
  });

  it('import_storyboard 追加模式保持 write 风险', () => {
    expect(
      resolveEffectiveRisk('import_storyboard', 'write', { mode: 'append' }),
    ).toBe('write');
  });

  it('import_storyboard 替换模式升级为 destructive', () => {
    expect(
      resolveEffectiveRisk('import_storyboard', 'write', { mode: 'replace' }),
    ).toBe('destructive');
  });

  it('import_storyboard 缺少 mode 时保持基础风险', () => {
    expect(resolveEffectiveRisk('import_storyboard', 'write', {})).toBe('write');
  });

  it('其他工具不按参数升级风险', () => {
    expect(resolveEffectiveRisk('set_storyboard_title', 'write', {})).toBe('write');
    expect(resolveEffectiveRisk('delete_shots', 'destructive', {})).toBe('destructive');
    expect(resolveEffectiveRisk('export_storyboard', 'export', { overwrite: true })).toBe('export');
  });

  it('解析非法输入不抛错，回退基础风险', () => {
    expect(resolveEffectiveRisk('import_storyboard', 'write', null)).toBe('write');
    expect(resolveEffectiveRisk('import_storyboard', 'write', 'not-an-object')).toBe('write');
  });

  it('首版不存在自动批准开关：非 read 风险一律需要批准', () => {
    // 无任何 “autoApprove” 选项可绕过；该断言锁定策略契约。
    const allRisks: AgentToolRisk[] = ['read', 'write', 'destructive', 'export'];
    for (const risk of allRisks) {
      expect(requiresApproval(risk)).toBe(risk !== 'read');
    }
  });

  it('isCancelledDecision 仅识别 cancelled 语义', () => {
    expect(isCancelledDecision('cancelled')).toBe(true);
    expect(isCancelledDecision('approve')).toBe(false);
    expect(isCancelledDecision('reject')).toBe(false);
  });
});
