import { createContext, useContext } from 'react';
import type { Services } from './services';

/** 服务集合 React 上下文；测试可通过 Provider 注入假 services。 */
export const ServicesContext = createContext<Services | null>(null);

export function useServices(): Services {
  const services = useContext(ServicesContext);
  if (services === null) {
    throw new Error('ServicesContext 未提供');
  }
  return services;
}
