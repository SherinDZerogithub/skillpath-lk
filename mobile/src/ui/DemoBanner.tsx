import Ionicons from '@expo/vector-icons/Ionicons';
import { useQuery } from '@tanstack/react-query';
import { Text, View } from 'react-native';

import * as Api from '@/api/endpoints';
import { colors } from './theme';

/** Same rule as the web app: a banner while any synthetic demo record is loaded. */
export function DemoBanner() {
  const q = useQuery({ queryKey: ['demo-status'], queryFn: Api.demoStatus, staleTime: 5 * 60_000 });
  if (!q.data?.demo_data_loaded) return null;
  return (
    <View style={{ flexDirection: 'row', gap: 8, backgroundColor: colors.demoSoft, borderColor: colors.demoBorder, borderWidth: 1, padding: 10, borderRadius: 10 }}>
      <Ionicons name="flask-outline" size={18} color={colors.demo} />
      <Text style={{ flex: 1, color: colors.demo, fontSize: 13 }}>
        Demo data is loaded. Figures marked “demo” are synthetic and for demonstration only.
      </Text>
    </View>
  );
}
