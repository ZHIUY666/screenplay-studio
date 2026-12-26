import { errorDiagnostic } from './diagnostics';
import type { Diagnostic } from './diagnostics';

/** 单个属性：key 与已还原转义后的 value。 */
export interface ParsedAttribute {
  readonly key: string;
  readonly value: string;
}

export interface AttributeParseResult {
  readonly attributes: readonly ParsedAttribute[];
  readonly errors: readonly Diagnostic[];
  /** 闭合 `}` 在该行中的下标；属性块未闭合时为 -1。 */
  readonly closeBraceIndex: number;
}

const WS = /\s/;
const KEY_STOP = /[\s=,}"]/;
const VALUE_STOP = /[\s,}"=]/;

/**
 * 解析标签行中的 `{...}` 属性块。
 * 仅负责语法与转义还原；属性名是否允许、id 格式校验由解析器按元素类型完成。
 * 语法错误时记录诊断并尽量恢复；不抛异常。
 */
export function parseAttributeBlock(line: string, braceIndex: number, lineNumber: number): AttributeParseResult {
  const attributes: ParsedAttribute[] = [];
  const errors: Diagnostic[] = [];
  const length = line.length;
  let index = braceIndex + 1;

  const skipWhitespace = (): void => {
    while (index < length && WS.test(line[index] ?? '')) index += 1;
  };
  const fatal = (message: string, column: number): void => {
    errors.push(errorDiagnostic('FORMAT_INVALID_ATTRIBUTE', message, lineNumber, column));
  };

  skipWhitespace();
  if (line[index] === '}') return { attributes, errors, closeBraceIndex: index };

  let closed = false;
  while (index < length) {
    const keyStart = index;
    while (index < length && !KEY_STOP.test(line[index] ?? '')) index += 1;
    const key = line.slice(keyStart, index);
    if (key === '') {
      fatal('属性 key 为空或缺少 =', index + 1);
      break;
    }
    skipWhitespace();
    if (line[index] !== '=') {
      fatal(`属性 ${key} 缺少 =`, index + 1);
      break;
    }
    index += 1;
    skipWhitespace();

    let value: string;
    if (line[index] === '"') {
      index += 1;
      let unescaped = '';
      let quoteClosed = false;
      while (index < length) {
        const char = line[index] ?? '';
        if (char === '"') {
          quoteClosed = true;
          index += 1;
          break;
        }
        if (char === '\\') {
          const next = line[index + 1] ?? '';
          if (next === '"' || next === '\\') {
            unescaped += next;
            index += 2;
          } else {
            unescaped += char;
            index += 1;
          }
        } else {
          unescaped += char;
          index += 1;
        }
      }
      if (!quoteClosed) {
        fatal(`属性 ${key} 的引号未闭合`, index);
        break;
      }
      value = unescaped;
    } else {
      const valueStart = index;
      while (index < length && !VALUE_STOP.test(line[index] ?? '')) index += 1;
      value = line.slice(valueStart, index);
      if (value === '') {
        fatal(`属性 ${key} 的值为空`, index + 1);
        break;
      }
      if (line[index] === '"' || line[index] === '=') {
        fatal(`属性 ${key} 的裸值含非法字符`, index + 1);
        break;
      }
    }

    if (attributes.some((attr) => attr.key === key)) {
      fatal(`属性 ${key} 重复`, keyStart + 1);
    } else {
      attributes.push({ key, value });
    }

    skipWhitespace();
    if (line[index] === ',') {
      index += 1;
      skipWhitespace();
      if (line[index] === '}') {
        closed = true;
        break;
      }
      continue;
    }
    if (line[index] === '}') {
      closed = true;
      break;
    }
    fatal('属性块语法错误', index + 1);
    break;
  }

  if (!closed) {
    if (errors.length === 0) fatal('属性块缺少 }', length);
    return { attributes, errors, closeBraceIndex: -1 };
  }
  return { attributes, errors, closeBraceIndex: index };
}
