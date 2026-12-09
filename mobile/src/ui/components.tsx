import Ionicons from '@expo/vector-icons/Ionicons';
import { ComponentProps, ReactNode } from 'react';
import {
  ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleProp, StyleSheet, Text, TextInput, TextInputProps, TextStyle,
  View, ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { avatarColours, colors, radius, space } from './theme';
import type { AvatarColour } from '@/api/types';

export type IconName = ComponentProps<typeof Ionicons>['name'];

export function Screen({ children, refreshing, onRefresh, scroll = true, padded = true }: {
  children: ReactNode; refreshing?: boolean; onRefresh?: () => void; scroll?: boolean; padded?: boolean;
}) {
  const inner = padded ? { padding: space.lg, gap: space.md, paddingBottom: space.xl * 2 } : undefined;
  return (
    <SafeAreaView style={styles.screen} edges={['left', 'right']}>
      {scroll ? (
        <ScrollView
          contentContainerStyle={inner}
          keyboardShouldPersistTaps="handled"
          refreshControl={onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} colors={[colors.primary]} /> : undefined}
        >
          {children}
        </ScrollView>
      ) : (
        <View style={[{ flex: 1 }, inner]}>{children}</View>
      )}
    </SafeAreaView>
  );
}

export function Card({ children, style, onPress }: { children: ReactNode; style?: StyleProp<ViewStyle>; onPress?: () => void }) {
  if (onPress) {
    return (
      <Pressable onPress={onPress} style={({ pressed }) => [styles.card, pressed && { opacity: 0.85 }, style]} android_ripple={{ color: colors.border }}>
        {children}
      </Pressable>
    );
  }
  return <View style={[styles.card, style]}>{children}</View>;
}

export function H1({ children }: { children: ReactNode }) {
  return <Text style={styles.h1}>{children}</Text>;
}
export function H2({ children }: { children: ReactNode }) {
  return <Text style={styles.h2}>{children}</Text>;
}
export function P({ children, muted, small, style, numberOfLines }: {
  children: ReactNode; muted?: boolean; small?: boolean; style?: StyleProp<TextStyle>; numberOfLines?: number;
}) {
  return (
    <Text numberOfLines={numberOfLines} style={[styles.p, muted && { color: colors.muted }, small && { fontSize: 13 }, style]}>
      {children}
    </Text>
  );
}

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';
export function Button({ title, onPress, variant = 'primary', loading, disabled, icon, small, style }: {
  title: string; onPress: () => void; variant?: Variant; loading?: boolean; disabled?: boolean; icon?: IconName; small?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const bg = { primary: colors.primary, secondary: colors.primarySoft, ghost: 'transparent', danger: colors.missing }[variant];
  const fg = { primary: '#fff', secondary: colors.primary, ghost: colors.primary, danger: '#fff' }[variant];
  const off = disabled || loading;
  return (
    <Pressable
      onPress={onPress}
      disabled={off}
      accessibilityRole="button"
      style={({ pressed }) => [
        styles.btn, small && styles.btnSmall, { backgroundColor: bg },
        variant === 'ghost' && { borderWidth: 1, borderColor: colors.border },
        (pressed || off) && { opacity: off ? 0.5 : 0.85 }, style,
      ]}
    >
      {loading ? <ActivityIndicator color={fg} /> : (
        <View style={styles.row}>
          {icon && <Ionicons name={icon} size={small ? 15 : 18} color={fg} />}
          <Text style={[styles.btnText, small && { fontSize: 13 }, { color: fg }]}>{title}</Text>
        </View>
      )}
    </Pressable>
  );
}

export function Field({ label, hint, ...props }: TextInputProps & { label?: string; hint?: string }) {
  return (
    <View style={{ gap: 4 }}>
      {label && <Text style={styles.label}>{label}</Text>}
      <TextInput placeholderTextColor="#A39A92" {...props} style={[styles.input, props.multiline && { minHeight: 110, textAlignVertical: 'top' }, props.style]} />
      {hint && <Text style={styles.hint}>{hint}</Text>}
    </View>
  );
}

export function Chip({ label, selected, onPress, tone }: { label: string; selected?: boolean; onPress?: () => void; tone?: Tone }) {
  const t = tone ? tones[tone] : selected ? { bg: colors.primary, fg: '#fff' } : { bg: colors.card, fg: colors.text };
  return (
    <Pressable onPress={onPress} disabled={!onPress} style={[styles.chip, { backgroundColor: t.bg, borderColor: selected || tone ? t.bg : colors.border }]}>
      <Text style={{ color: t.fg, fontSize: 13, fontWeight: '600' }}>{label}</Text>
    </Pressable>
  );
}

export type Tone = 'have' | 'missing' | 'progress' | 'optional' | 'demo' | 'gold';
const tones: Record<Tone, { bg: string; fg: string }> = {
  have: { bg: colors.haveSoft, fg: colors.have },
  missing: { bg: colors.missingSoft, fg: colors.missing },
  progress: { bg: colors.progressSoft, fg: colors.progress },
  optional: { bg: colors.optionalSoft, fg: colors.optional },
  demo: { bg: colors.demoSoft, fg: colors.demo },
  gold: { bg: colors.goldSoft, fg: colors.gold },
};

export function Badge({ label, tone = 'optional' }: { label: string; tone?: Tone }) {
  return (
    <View style={[styles.badge, { backgroundColor: tones[tone].bg }]}>
      <Text style={{ color: tones[tone].fg, fontSize: 11, fontWeight: '700' }}>{label}</Text>
    </View>
  );
}

export function Avatar({ name, colour = 'sun', size = 36 }: { name: string; colour?: AvatarColour | null; size?: number }) {
  const palette = avatarColours[colour ?? 'sun'];
  return <View accessibilityLabel={`${name} avatar`} style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: palette.bg, alignItems: 'center', justifyContent: 'center' }}>
    <Text style={{ color: palette.fg, fontWeight: '800', fontSize: size * 0.42 }}>{name.trim().charAt(0).toUpperCase()}</Text>
  </View>;
}

export function Progress({ value, color = colors.have }: { value: number; color?: string }) {
  const pct = Math.max(0, Math.min(1, value));
  return (
    <View style={styles.track}>
      <View style={[styles.fill, { width: `${pct * 100}%`, backgroundColor: color }]} />
    </View>
  );
}

export function Segmented<T extends string>({ value, options, onChange }: {
  value: T; options: { value: T; label: string }[]; onChange: (v: T) => void;
}) {
  return (
    <View style={styles.segment}>
      {options.map((o) => (
        <Pressable key={o.value} onPress={() => onChange(o.value)} style={[styles.segItem, value === o.value && styles.segActive]}>
          <Text style={[styles.segText, value === o.value && { color: colors.primary }]}>{o.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

export function Loading({ label }: { label?: string }) {
  return (
    <View style={styles.center}>
      <ActivityIndicator color={colors.primary} size="large" />
      {label && <P muted>{label}</P>}
    </View>
  );
}

export function ErrorBox({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const msg = error instanceof Error ? error.message : String(error);
  return (
    <View style={styles.error}>
      <Ionicons name="alert-circle" size={20} color={colors.missing} />
      <View style={{ flex: 1, gap: 6 }}>
        <Text style={{ color: colors.missing }}>{msg}</Text>
        {onRetry && <Button title="Try again" small variant="ghost" onPress={onRetry} style={{ alignSelf: 'flex-start' }} />}
      </View>
    </View>
  );
}

export function Empty({ icon = 'leaf-outline', title, body, action }: { icon?: IconName; title: string; body?: string; action?: ReactNode }) {
  return (
    <View style={[styles.center, { paddingVertical: space.xl }]}>
      <Ionicons name={icon} size={36} color={colors.muted} />
      <Text style={[styles.h2, { textAlign: 'center' }]}>{title}</Text>
      {body && <P muted style={{ textAlign: 'center' }}>{body}</P>}
      {action}
    </View>
  );
}

export function Row({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.row, style]}>{children}</View>;
}

export function Divider() {
  return <View style={{ height: 1, backgroundColor: colors.border, marginVertical: space.xs }} />;
}

export function Checkbox({ checked, onPress, label, sub }: { checked: boolean; onPress: () => void; label: string; sub?: string }) {
  return (
    <Pressable onPress={onPress} style={[styles.row, { paddingVertical: 6, alignItems: 'flex-start' }]} accessibilityRole="checkbox" accessibilityState={{ checked }}>
      <Ionicons name={checked ? 'checkbox' : 'square-outline'} size={22} color={checked ? colors.primary : colors.muted} />
      <View style={{ flex: 1 }}>
        <Text style={styles.p}>{label}</Text>
        {sub && <Text style={styles.hint}>{sub}</Text>}
      </View>
    </Pressable>
  );
}

export const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  card: { backgroundColor: colors.card, borderRadius: radius.lg, padding: space.lg, gap: space.sm, borderWidth: 1, borderColor: colors.border },
  h1: { fontSize: 24, fontWeight: '800', color: colors.text },
  h2: { fontSize: 17, fontWeight: '700', color: colors.text },
  p: { fontSize: 15, color: colors.text, lineHeight: 21 },
  label: { fontSize: 13, fontWeight: '700', color: colors.muted, textTransform: 'uppercase', letterSpacing: 0.5 },
  hint: { fontSize: 12, color: colors.muted },
  input: { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, paddingHorizontal: 14, paddingVertical: 12, fontSize: 16, color: colors.text },
  btn: { borderRadius: radius.md, paddingVertical: 13, paddingHorizontal: 18, alignItems: 'center', justifyContent: 'center' },
  btnSmall: { paddingVertical: 8, paddingHorizontal: 12 },
  btnText: { fontSize: 16, fontWeight: '700' },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  chip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: radius.pill, borderWidth: 1 },
  badge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: radius.pill, alignSelf: 'flex-start' },
  track: { height: 10, backgroundColor: colors.border, borderRadius: radius.pill, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: radius.pill },
  segment: { flexDirection: 'row', backgroundColor: colors.primarySoft, borderRadius: radius.md, padding: 3 },
  segItem: { flex: 1, paddingVertical: 9, alignItems: 'center', borderRadius: radius.sm },
  segActive: { backgroundColor: colors.card },
  segText: { fontWeight: '700', color: colors.muted },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.sm, padding: space.lg },
  error: { flexDirection: 'row', gap: space.sm, backgroundColor: colors.missingSoft, padding: space.md, borderRadius: radius.md },
});
