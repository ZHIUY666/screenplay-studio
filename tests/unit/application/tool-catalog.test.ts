import { describe, expect, it } from 'vitest';
import { TOOLS as MCP_TOOLS, findTool as mcpFindTool } from '@mcp/tools';
import {
  TOOLS,
  findTool,
  type ToolDefinition,
  type ToolExposure,
  type ToolRisk,
} from '@application/project-workspace';

/** MCP 对外暴露的 16 个工具（名称与顺序保持稳定契约）。 */
const EXPECTED_MCP_NAMES = [
  'project_info',
  'list_scripts',
  'read_script',
  'list_storyboards',
  'read_storyboard',
  'create_storyboard',
  'set_storyboard_title',
  'add_shot',
  'add_shots',
  'update_shot',
  'delete_shots',
  'move_shots',
  'renumber_shots',
  'breakdown_scene',
  'import_storyboard',
  'export_storyboard',
] as const;

/** 风险分类约定：read 自动执行；destructive / export / write 逐次批准。 */
const EXPECTED_RISK: Readonly<Record<string, ToolRisk>> = {
  project_info: 'read',
  list_scripts: 'read',
  read_script: 'read',
  list_storyboards: 'read',
  read_storyboard: 'read',
  get_active_context: 'read',
  delete_shots: 'destructive',
  export_storyboard: 'export',
  create_storyboard: 'write',
  set_storyboard_title: 'write',
  add_shot: 'write',
  add_shots: 'write',
  update_shot: 'write',
  move_shots: 'write',
  renumber_shots: 'write',
  breakdown_scene: 'write',
  import_storyboard: 'write',
};

const ALLOWED_RISKS: readonly ToolRisk[] = ['read', 'write', 'destructive', 'export'];
const ALLOWED_EXPOSURES: readonly ToolExposure[] = ['mcp', 'in-app', 'both'];

function catalogByName(): Map<string, ToolDefinition> {
  return new Map(TOOLS.map((tool) => [tool.name, tool]));
}

describe('共享工具目录 tool-catalog', () => {
  it('注册全部 16 个 MCP 工具 + 应用内 get_active_context，名称唯一', () => {
    expect(TOOLS).toHaveLength(17);
    const names = TOOLS.map((tool) => tool.name);
    expect(new Set(names).size).toBe(names.length);
    expect(names).toContain('get_active_context');
    for (const name of EXPECTED_MCP_NAMES) expect(names).toContain(name);
  });

  it('每个工具具备 name/description/Zod schema/JSON Schema/risk/exposure/run', () => {
    for (const tool of TOOLS) {
      expect(typeof tool.name).toBe('string');
      expect(tool.name.length).toBeGreaterThan(0);
      expect(typeof tool.description).toBe('string');
      expect(tool.description.length).toBeGreaterThan(0);

      expect(typeof tool.schema.safeParse).toBe('function');
      expect(typeof tool.run).toBe('function');

      expect(ALLOWED_RISKS).toContain(tool.risk);
      expect(ALLOWED_EXPOSURES).toContain(tool.exposure);

      const schema = tool.inputSchema;
      expect(schema.type).toBe('object');
      expect(schema.additionalProperties).toBe(false);
      expect(typeof schema.properties).toBe('object');
      const required = schema.required;
      if (required !== undefined && required !== null) {
        expect(Array.isArray(required)).toBe(true);
        for (const key of required as readonly string[]) expect(typeof key).toBe('string');
      }
    }
  });

  it('risk 与 exposure 分类符合约定', () => {
    const byName = catalogByName();
    for (const [name, expectedRisk] of Object.entries(EXPECTED_RISK)) {
      const tool = byName.get(name);
      expect(tool, `缺少工具 ${name}`).toBeDefined();
      expect(tool!.risk).toBe(expectedRisk);
    }
    // 除 get_active_context 外全部双向暴露；应用内工具不进 MCP。
    for (const tool of TOOLS) {
      if (tool.name === 'get_active_context') {
        expect(tool.exposure).toBe('in-app');
      } else {
        expect(tool.exposure).toBe('both');
      }
    }
  });

  it('findTool 按名查找，未知工具返回 undefined', () => {
    expect(findTool('read_storyboard')?.name).toBe('read_storyboard');
    expect(findTool('not_a_tool')).toBeUndefined();
  });

  it('Zod schema 接受合法入参并拒绝多余字段（strictObject）', () => {
    const read = findTool('read_storyboard')!;
    expect(read.schema.safeParse({ scriptId: 'sp_x' }).success).toBe(true);
    expect(read.schema.safeParse({ scriptId: 'sp_x', bogus: 1 }).success).toBe(false);

    const list = findTool('project_info')!;
    expect(list.schema.safeParse({}).success).toBe(true);
    expect(list.schema.safeParse({ extra: true }).success).toBe(false);
  });

  it('关键工具 JSON Schema 结构稳定（深比较快照）', () => {
    const byName = catalogByName();

    expect(byName.get('project_info')!.inputSchema).toEqual({
      type: 'object',
      additionalProperties: false,
      properties: {},
      required: [],
    });

    expect(byName.get('read_storyboard')!.inputSchema).toEqual({
      type: 'object',
      additionalProperties: false,
      properties: { scriptId: { type: 'string' } },
      required: ['scriptId'],
    });

    expect(byName.get('delete_shots')!.inputSchema).toEqual({
      type: 'object',
      additionalProperties: false,
      properties: {
        scriptId: { type: 'string' },
        expectedStamp: { type: ['object', 'null'] },
        shotIds: { type: 'array', items: { type: 'string' } },
      },
      required: ['scriptId', 'expectedStamp', 'shotIds'],
    });

    expect(byName.get('export_storyboard')!.inputSchema).toEqual({
      type: 'object',
      additionalProperties: false,
      properties: {
        scriptId: { type: 'string' },
        format: { type: 'string', enum: ['storyboard', 'csv', 'xlsx'] },
        fileName: { type: 'string' },
        overwrite: { type: 'boolean' },
      },
      required: ['scriptId', 'format'],
    });

    expect(byName.get('add_shot')!.inputSchema).toEqual({
      type: 'object',
      additionalProperties: false,
      properties: {
        scriptId: { type: 'string' },
        expectedStamp: { type: ['object', 'null'] },
        shot: { type: 'object', additionalProperties: false },
        position: { type: 'object', additionalProperties: false },
      },
      required: ['scriptId', 'expectedStamp', 'shot', 'position'],
    });
  });
});

describe('MCP 适配层工具过滤', () => {
  it('仅暴露 16 个 both 工具，应用内工具 get_active_context 不出现在 MCP 清单', () => {
    expect(MCP_TOOLS).toHaveLength(16);
    expect(MCP_TOOLS.map((tool) => tool.name)).toEqual([...EXPECTED_MCP_NAMES]);
    expect(mcpFindTool('get_active_context')).toBeUndefined();
  });

  it('MCP 工具与目录定义同源（name/description/inputSchema/schema/run 引用一致）', () => {
    const catalog = catalogByName();
    const mcpByName = new Map(MCP_TOOLS.map((tool) => [tool.name, tool]));
    for (const name of EXPECTED_MCP_NAMES) {
      const catalogTool = catalog.get(name)!;
      const mcpTool = mcpByName.get(name)!;
      expect(mcpTool.name).toBe(catalogTool.name);
      expect(mcpTool.description).toBe(catalogTool.description);
      expect(mcpTool.inputSchema).toBe(catalogTool.inputSchema);
      expect(mcpTool.schema).toBe(catalogTool.schema);
      expect(mcpTool.run).toBe(catalogTool.run);
    }
    // 目录中的应用内工具未被 MCP 适配层携带。
    expect(mcpByName.has('get_active_context')).toBe(false);
  });
});
