/**
 * 断言穷尽：对 `kind` 等可辨识联合做 switch 时必须以 `assertNever` 收尾，
 * 以后新增第七种元素时编译器会强制补齐所有分支。
 */
export function assertNever(value: never, message = 'Unexpected value'): never {
  throw new Error(`${message}: ${JSON.stringify(value)}`);
}