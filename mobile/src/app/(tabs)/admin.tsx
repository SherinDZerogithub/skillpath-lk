import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { ActivityIndicator, Alert, Switch, Text, View } from 'react-native';

import * as Api from '@/api/endpoints';
import type { AdminUser, Role } from '@/api/types';
import { useAuth } from '@/auth/AuthContext';
import { Badge, Button, Card, Chip, Empty, ErrorBox, Field, H2, Loading, P, Row, Screen } from '@/ui/components';
import { colors } from '@/ui/theme';

const ROLES: { value: Role; label: string }[] = [
  { value: 'student', label: 'Student' },
  { value: 'cgu', label: 'CGU' },
  { value: 'researcher', label: 'Researcher' },
  { value: 'it_admin', label: 'IT Admin' },
];

const USERS_KEY = ['admin-users'];
type Patch = Partial<Pick<AdminUser, 'role' | 'active'>>;
type Save = { id: number; patch: Patch; request: () => Promise<unknown> };

/** IT Administration: accounts, roles and departments (cannot approve career content). */
export default function Admin() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const [filter, setFilter] = useState('');
  const [dept, setDept] = useState('');
  const [faculty, setFaculty] = useState('Faculty of Computing');
  const users = useQuery({ queryKey: USERS_KEY, queryFn: Api.adminUsers, enabled: user?.role === 'it_admin' });

  // Accounts with a confirm open or a save in flight. A ref, so a quick double tap sees it before the
  // next render: one confirm, one request.
  const locks = useRef(new Set<number>());
  const inFlight = useRef(0);
  const [saving, setSaving] = useState<ReadonlySet<number>>(new Set());
  const [cardErrors, setCardErrors] = useState<Record<number, string>>({});
  const lock = (id: number) => {
    if (locks.current.has(id)) return false;
    locks.current.add(id);
    return true;
  };
  const unlock = (id: number) => locks.current.delete(id);
  const patchCache = (id: number, patch: Patch) =>
    qc.setQueryData<AdminUser[]>(USERS_KEY, (old) => old?.map((u) => (u.id === id ? { ...u, ...patch } : u)));

  const save = useMutation({
    mutationFn: (v: Save) => v.request(),
    onMutate: async (v) => {
      inFlight.current += 1;
      setSaving((s) => new Set(s).add(v.id));
      setCardErrors(({ [v.id]: _, ...rest }) => rest);
      await qc.cancelQueries({ queryKey: USERS_KEY });
      const prev = qc.getQueryData<AdminUser[]>(USERS_KEY)?.find((u) => u.id === v.id);
      // Show the new value straight away; undo only the fields this save changed if it fails.
      const rollback: Patch = {};
      if (prev && v.patch.role !== undefined) rollback.role = prev.role;
      if (prev && v.patch.active !== undefined) rollback.active = prev.active;
      patchCache(v.id, v.patch);
      return { rollback };
    },
    onError: (e, v, ctx) => {
      if (ctx) patchCache(v.id, ctx.rollback);
      setCardErrors((m) => ({ ...m, [v.id]: e instanceof Error ? e.message : String(e) }));
    },
    onSettled: (_d, _e, v) => {
      unlock(v.id);
      setSaving((s) => {
        const next = new Set(s);
        next.delete(v.id);
        return next;
      });
      inFlight.current -= 1;
      // Refetching while another card is still saving would overwrite its optimistic value.
      if (inFlight.current === 0) qc.invalidateQueries({ queryKey: USERS_KEY });
    },
  });
  const addDept = useMutation({
    mutationFn: () => Api.addDepartment(dept.trim(), faculty.trim()),
    onSuccess: () => {
      setDept('');
      Alert.alert('Department added');
    },
  });

  if (user?.role !== 'it_admin') return <Screen><Empty icon="lock-closed-outline" title="IT administrators only" /></Screen>;

  const needle = filter.trim().toLowerCase();
  const rows = (users.data ?? []).filter((u) => u.email.toLowerCase().includes(needle));
  const changeRole = (id: number, email: string, r: Role) => {
    if (!lock(id)) return;
    const cancel = () => unlock(id);
    Alert.alert('Change role?', `${email} → ${ROLES.find((x) => x.value === r)?.label}`, [
      { text: 'Cancel', style: 'cancel', onPress: cancel },
      { text: 'Change', onPress: () => save.mutate({ id, patch: { role: r }, request: () => Api.setRole(id, r) }) },
    ], { cancelable: true, onDismiss: cancel });
  };
  const changeActive = (id: number, email: string, next: boolean) => {
    if (!lock(id)) return;
    const cancel = () => unlock(id);
    const [title, message, action] = next
      ? [`Reactivate ${email}?`, "They'll be able to sign in again.", 'Reactivate']
      : [`Deactivate ${email}?`, "They'll be signed out on all devices and can't sign in until an IT admin reactivates them.", 'Deactivate'];
    Alert.alert(title, message, [
      { text: 'Cancel', style: 'cancel', onPress: cancel },
      {
        text: action,
        style: next ? 'default' : 'destructive',
        onPress: () => save.mutate({ id, patch: { active: next }, request: () => Api.setActive(id, next) }),
      },
    ], { cancelable: true, onDismiss: cancel });
  };

  return (
    <Screen refreshing={users.isRefetching} onRefresh={() => users.refetch()}>
      <Card>
        <H2>Accounts</H2>
        <P muted small>Roles: Student · CGU (reviews career content, moderates peer help) · IT Admin (accounts only).</P>
        <Field placeholder="Filter by e-mail" value={filter} onChangeText={setFilter} autoCapitalize="none" />
      </Card>
      {users.isLoading && <Loading />}
      {users.error && <ErrorBox error={users.error} onRetry={() => users.refetch()} retrying={users.isRefetching} />}
      {rows.map((u) => {
        const self = u.id === user.id;
        const busy = saving.has(u.id);
        const cardError = cardErrors[u.id];
        return (
          <Card key={u.id} style={{ opacity: u.active ? 1 : 0.6 }}>
            <Row style={{ justifyContent: 'space-between' }}>
              <View style={{ flex: 1, gap: 4 }}>
                <Text style={{ fontWeight: '700', color: colors.text }}>{u.email}</Text>
                <Row style={{ alignItems: 'center' }}>
                  <Text style={{ fontSize: 12, color: colors.muted }}>#{u.id}</Text>
                  {!u.active && <Badge label="Deactivated" tone="missing" />}
                </Row>
              </View>
              {self ? (
                <P muted small>This is you</P>
              ) : (
                <Row style={{ alignItems: 'center' }}>
                  {busy && <ActivityIndicator size="small" color={colors.primary} accessibilityLabel="Saving" />}
                  <Switch
                    value={u.active}
                    disabled={busy}
                    onValueChange={(v) => changeActive(u.id, u.email, v)}
                    trackColor={{ true: colors.have }}
                    accessibilityLabel={`${u.email} active`}
                  />
                </Row>
              )}
            </Row>
            <Row style={{ flexWrap: 'wrap', opacity: busy ? 0.5 : 1 }}>
              {ROLES.map((r) => (
                <Chip
                  key={r.value}
                  label={r.label}
                  selected={u.role === r.value}
                  onPress={u.role === r.value || self || busy ? undefined : () => changeRole(u.id, u.email, r.value)}
                />
              ))}
            </Row>
            {!!cardError && (
              <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={{ color: colors.missing, fontSize: 13 }}>
                {cardError}
              </Text>
            )}
          </Card>
        );
      })}
      <Card>
        <H2>Add a department</H2>
        <Field label="Department" value={dept} onChangeText={setDept} placeholder="Department of Computer Science" />
        <Field label="Faculty" value={faculty} onChangeText={setFaculty} />
        {addDept.error && <ErrorBox error={addDept.error} />}
        <Button title="Add department" icon="add" onPress={() => addDept.mutate()} loading={addDept.isPending} disabled={!dept.trim() || !faculty.trim()} />
      </Card>
    </Screen>
  );
}
