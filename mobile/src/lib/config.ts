import { useQuery } from '@tanstack/react-query';

import * as Api from '@/api/endpoints';

export { appVariant, isProduction } from './appVariant';

export function useConfig() {
  const query = useQuery({ queryKey: ['config'], queryFn: Api.config, staleTime: 10 * 60_000 });
  return { ...query, allowPaid: query.data?.allow_paid_sessions ?? false };
}

