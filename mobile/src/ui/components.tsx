import Ionicons from '@expo/vector-icons/Ionicons';
import { ComponentProps, ReactNode, Ref, useEffect, useRef } from 'react';
import {
  AccessibilityInfo, ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleProp, StyleSheet, Text, TextInput, TextInputProps, TextStyle,
  View, ViewStyle,
} from 'react-native';
import type { ScrollViewInstance, ScrollViewProps } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { avatarColours, colors, radius, space } from './theme';
import type { AvatarColour } from '@/api/types';

export type IconName = ComponentProps<typeof Ionicons>['name'];

export function Screen({ children, refreshing, onRefresh, scroll = true, padded = true, scrollRef, scrollProps, header, footer }: {
  children: ReactNode; refreshing?: boolean; onRefresh?: () => void; scroll?: boolean; padded?: boolean;
  /** Forwarded to the ScrollView, e.g. to scroll back to the top. */
  scrollRef?: Ref<ScrollViewInstance>;
  /** Extra ScrollView props (scroll/drag handlers etc.). */
  scrollProps?: Omit<ScrollViewProps, 'ref' | 'children' | 'contentContainerStyle' | 'refreshControl'>;
  /** Fixed above the scrolling content. */
  header?: ReactNode;
  /** Fixed below the scrolling content; the bottom safe-area inset is added for you. */
  footer?: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const inner = padded ? { padding: space.lg, gap: space.md, paddingBottom: space.xl * 2 } : undefined;
  return (
    <SafeAreaView style={styles.screen} edges={['left', 'right']}>
      {header}
      {scroll ? (
        <ScrollView
          {...scrollProps}
          ref={scrollRef}
          contentContainerStyle={inner}
          keyboardShouldPersistTaps="handled"
          refreshControl={onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} colors={[colors.primary]} /> : undefined}
        >
          {children}
        </ScrollView>
      ) : (
        <View style={[{ flex: 1 }, inner]}>{children}</View>
      )}
      {footer && <View style={[styles.footer, { paddingBottom: space.md + insets.bottom }]}>{footer}</View>}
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
  return <Text accessibilityRole="header" style={styles.h2}>{children}</Text>;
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
export function Button({ title, onPress, variant = 'primary', loading, disabled, icon, small, style, accessibilityLabel, accessibilityRole = 'button' }: {
  title: string; onPress: () => void; variant?: Variant; loading?: boolean; disabled?: boolean; icon?: IconName; small?: boolean;
  style?: StyleProp<ViewStyle>; accessibilityLabel?: string; accessibilityRole?: 'button' | 'link';
}) {
  const bg = { primary: colors.primary, secondary: colors.primarySoft, ghost: 'transparent', danger: colors.missing }[variant];
  const fg = { primary: colors.onPrimary, secondary: colors.primary, ghost: colors.primary, danger: colors.onPrimary }[variant];
  const off = disabled || loading;
  return (
    <Pressable
      onPress={onPress}
      disabled={off}
      accessibilityRole={accessibilityRole}
      accessibilityLabel={accessibilityLabel}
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

/** A labelled text input. `error` replaces the hint, turns the border red and is announced to screen readers. */
export function Field({ label, hint, error, ...props }: TextInputProps & { label?: string; hint?: string; error?: string }) {
  return (
    <View style={{ gap: 4 }}>
      {label && <Text style={styles.label}>{label}</Text>}
      <TextInput placeholderTextColor={colors.placeholder} {...props}
        accessibilityHint={error ?? props.accessibilityHint}
        style={[styles.input, props.multiline && { minHeight: 110, textAlignVertical: 'top' }, error ? { borderColor: colors.missing } : null, props.style]} />
      {error
        ? <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={[styles.hint, { color: colors.missing }]}>{error}</Text>
        : hint && <Text style={styles.hint}>{hint}</Text>}
    </View>
  );
}

export function Chip({ label, selected, onPress, tone, disabled, icon, iconAfter, accessibilityLabel }: {
  label: string; selected?: boolean; onPress?: () => void; tone?: Tone; disabled?: boolean; icon?: IconName;
  /** Put the icon after the label (e.g. an arrow on a chip that navigates). */
  iconAfter?: boolean; accessibilityLabel?: string;
}) {
  const t = tone ? tones[tone] : selected ? { bg: colors.primary, fg: colors.onPrimary } : { bg: colors.card, fg: colors.text };
  const ic = icon ?? (tone === 'goal' ? 'star' : undefined);
  const iconEl = ic && <Ionicons name={ic} size={13} color={tone === 'goal' ? colors.gold : t.fg} />;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || !onPress}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={accessibilityLabel}
      accessibilityState={onPress ? { selected: !!selected, disabled: !!disabled } : undefined}
      style={[styles.chip, { backgroundColor: t.bg, borderColor: selected || tone ? t.bg : colors.border }, disabled && { opacity: 0.4 }]}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
        {!iconAfter && iconEl}
        <Text style={{ color: t.fg, fontSize: 13, fontWeight: '600' }}>{label}</Text>
        {iconAfter && iconEl}
      </View>
    </Pressable>
  );
}

/** Same meanings as the web app: have = leaf (skills you have), missing = hibiscus (gaps, errors),
 *  progress = sun (in progress, roadmap), gold = sun (achievements, finished, local picks),
 *  goal = sun-100 with a star (the student's chosen career), optional = neutral, demo = synthetic data. */
export type Tone = 'have' | 'missing' | 'progress' | 'optional' | 'demo' | 'gold' | 'goal';
const tones: Record<Tone, { bg: string; fg: string }> = {
  have: { bg: colors.haveSoft, fg: colors.have },
  missing: { bg: colors.missingSoft, fg: colors.missing },
  progress: { bg: colors.progressSoft, fg: colors.progress },
  optional: { bg: colors.optionalSoft, fg: colors.optional },
  demo: { bg: colors.demoSoft, fg: colors.demo },
  // sun-500 text on sun-50 is only ~2:1, so text uses sun-700 (as web's bg-sun-100 text-sun-700 chips)
  gold: { bg: colors.goalSoft, fg: colors.progress },
  goal: { bg: colors.goalSoft, fg: colors.progress },
};

export function Badge({ label, tone = 'optional', icon }: { label: string; tone?: Tone; icon?: IconName }) {
  const ic = icon ?? (tone === 'goal' ? 'star' : undefined);
  return (
    <View style={[styles.badge, { backgroundColor: tones[tone].bg }, !!ic && { flexDirection: 'row', alignItems: 'center', gap: 4 }]}>
      {ic && <Ionicons name={ic} size={12} color={tone === 'goal' ? colors.gold : tones[tone].fg} />}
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

/** A horizontally scrollable tab strip. Each tab is sized to its content (never truncated), can carry a
 *  count pill, and the selected tab is scrolled into view when it changes. */
export function TabStrip<T extends string>({ value, tabs, onChange, accessibilityLabel }: {
  value: T;
  tabs: { value: T; label: string; count?: number; tone?: Tone; accessibilityLabel?: string }[];
  onChange: (v: T) => void;
  accessibilityLabel?: string;
}) {
  const scroller = useRef<ScrollViewInstance>(null);
  const layouts = useRef(new Map<T, { x: number; width: number }>());
  const viewport = useRef(0);
  const reveal = (v: T, animated = true) => {
    const l = layouts.current.get(v);
    if (!l || !scroller.current) return;
    // Centre the tab when there's room; scrollTo clamps at both ends.
    scroller.current.scrollTo({ x: Math.max(0, l.x - (viewport.current - l.width) / 2), animated });
  };
  useEffect(() => { reveal(value); }, [value]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <View style={styles.tabStrip}>
      <ScrollView
        ref={scroller}
        horizontal
        showsHorizontalScrollIndicator={false}
        accessibilityRole="tablist"
        accessibilityLabel={accessibilityLabel}
        onLayout={(e) => { viewport.current = e.nativeEvent.layout.width; }}
        contentContainerStyle={{ paddingHorizontal: space.xs, gap: space.xs }}
      >
        {tabs.map((t) => {
          const selected = t.value === value;
          const n = t.count ?? 0;
          return (
            <Pressable
              key={t.value}
              onPress={() => onChange(t.value)}
              onLayout={(e) => {
                const { x, width } = e.nativeEvent.layout;
                layouts.current.set(t.value, { x, width });
                if (selected) reveal(t.value, false);
              }}
              accessibilityRole="tab"
              accessibilityState={{ selected }}
              accessibilityLabel={t.accessibilityLabel ?? (t.count === undefined ? t.label : `${t.label}, ${n} waiting`)}
              style={({ pressed }) => [styles.tab, selected && styles.tabActive, pressed && { opacity: 0.7 }]}
            >
              <Text style={[styles.tabText, selected && { color: colors.primary }]}>{t.label}</Text>
              {n > 0 && (
                <View style={[styles.tabCount, { backgroundColor: tones[t.tone ?? 'optional'].bg }]}>
                  <Text style={{ color: tones[t.tone ?? 'optional'].fg, fontSize: 12, fontWeight: '800' }}>{n}</Text>
                </View>
              )}
            </Pressable>
          );
        })}
      </ScrollView>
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

export function ErrorBox({ error, onRetry, retrying = false }: { error: unknown; onRetry?: () => void; retrying?: boolean }) {
  const msg = error instanceof Error ? error.message : String(error);
  return (
    <View style={styles.error} accessibilityRole="alert" accessibilityLiveRegion="assertive">
      <Ionicons name="alert-circle" size={20} color={colors.missing} />
      <View style={{ flex: 1, gap: 6 }}>
        <Text style={{ color: colors.missing }}>We couldn't load this page. Check your connection and try again.</Text>
        {!!msg && <Text style={{ color: colors.muted, fontSize: 12 }}>{msg}</Text>}
        {onRetry && <Button title="Try again" small variant="ghost" onPress={onRetry} loading={retrying} style={{ alignSelf: 'flex-start' }} />}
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

/**
 * Bottom-of-screen message with an optional action (React Native has no built-in toast).
 * Render it outside the ScrollView, as a sibling of <Screen>, and give it a `key` per message
 * so the auto-dismiss timer restarts for each new one.
 */
export function Snackbar({ message, actionLabel, onAction, onDismiss, duration = 7000 }: {
  message: string; actionLabel?: string; onAction?: () => void; onDismiss: () => void; duration?: number;
}) {
  const insets = useSafeAreaInsets();
  const dismiss = useRef(onDismiss);
  useEffect(() => { dismiss.current = onDismiss; }, [onDismiss]);
  useEffect(() => {
    AccessibilityInfo.announceForAccessibility(message);
    const t = setTimeout(() => dismiss.current(), duration);
    return () => clearTimeout(t);
  }, [message, duration]);
  return (
    <View style={[styles.snack, { bottom: insets.bottom + space.lg }]} accessibilityLiveRegion="polite">
      <Text style={{ flex: 1, color: colors.onPrimary, fontSize: 15 }}>{message}</Text>
      {actionLabel && onAction && (
        <Pressable
          onPress={() => { onAction(); onDismiss(); }}
          accessibilityRole="button"
          hitSlop={8}
          style={({ pressed }) => [{ paddingHorizontal: 8, paddingVertical: 6 }, pressed && { opacity: 0.7 }]}
        >
          <Text style={{ color: colors.gold, fontWeight: '800', fontSize: 15 }}>{actionLabel}</Text>
        </Pressable>
      )}
    </View>
  );
}

export const styles = StyleSheet.create({
  footer: {
    paddingHorizontal: space.lg, paddingTop: space.md, gap: space.sm,
    backgroundColor: colors.card, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border,
  },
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
  tabStrip: { borderBottomWidth: 1, borderBottomColor: colors.border, marginHorizontal: -space.xs },
  tab: {
    minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: space.md,
    borderBottomWidth: 3, borderBottomColor: 'transparent',
  },
  tabActive: { borderBottomColor: colors.primary },
  tabText: { fontWeight: '700', fontSize: 14, color: colors.muted },
  tabCount: { minWidth: 22, paddingHorizontal: 7, paddingVertical: 1, borderRadius: radius.pill, alignItems: 'center' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.sm, padding: space.lg },
  snack: {
    position: 'absolute', left: space.lg, right: space.lg, flexDirection: 'row', alignItems: 'center', gap: space.sm,
    backgroundColor: colors.text, borderRadius: radius.md, paddingVertical: space.md, paddingLeft: space.lg, paddingRight: space.sm,
    elevation: 6, shadowColor: colors.shadow, shadowOpacity: 0.2, shadowRadius: 8, shadowOffset: { width: 0, height: 3 },
  },
  error: { flexDirection: 'row', gap: space.sm, backgroundColor: colors.missingSoft, padding: space.md, borderRadius: radius.md },
});
