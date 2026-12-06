import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Alert, Switch, Text, View } from 'react-native';

import * as Api from '@/api/endpoints';
import type { Role } from '@/api/types';
import { useAuth } from '@/auth/AuthContext';
import { Button, Card, Chip, Empty, ErrorBox, Field, H2, Loading, P, Row, Screen } from '@/ui/components';
import { colors } from '@/ui/theme';

const ROLES: { value: Role; label: string }[] = [
  { value: 'student', label: 'Student' },
  { value: 'cgu', label: 'CGU' },
  { value: 'it_admin', label: 'IT Admin' },
];

/** IT Administration: accounts, roles and departments (cannot approve career content). */
export default function Admin() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const [filter, setFilter] = useState('');
  const [dept, setDept] = useState('');
  const [faculty, setFaculty] = useState('Faculty of Computing');
  const users = useQuery({ queryKey: ['admin-users'], queryFn: Api.adminUsers, enabled: user?.role === 'it_admin' });
  const done = () => qc.invalidateQueries({ queryKey: ['admin-users'] });
  const role = useMutation({ mutationFn: (v: { id: number; role: Role }) => Api.setRole(v.id, v.role), onSuccess: done });
  const active = useMutation({ mutationFn: (v: { id: number; active: boolean }) => Api.setActive(v.id, v.active), onSuccess: done });
  const addDept = useMutation({
    mutationFn: () => Api.addDepartment(dept.trim(), faculty.trim()),
    onSuccess: () => {
      setDept('');
      Alert.alert('Department added');
    },
  });

  if (user?.role !== 'it_admin') return <Screen><Empty icon="lock-closed-outline" title="IT administrators only" /></Screen>;

  const rows = (users.data ?? []).filter((u) => u.email.includes(filter.trim().toLowerCase()));
  const changeRole = (id: number, email: string, r: Role) =>
    Alert.alert('Change role?', `${email} → ${ROLES.find((x) => x.value === r)?.label}`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Change', onPress: () => role.mutate({ id, role: r }) },
    ]);

  return (
    <Screen refreshing={users.isRefetching} onRefresh={() => users.refetch()}>
      <Card>
        <H2>Accounts</H2>
        <P muted small>Roles: Student · CGU (reviews career content, moderates peer help) · IT Admin (accounts only).</P>
        <Field placeholder="Filter by e-mail" value={filter} onChangeText={setFilter} autoCapitalize="none" />
      </Card>
      {users.isLoading && <Loading />}
      {(users.error || role.error || active.error) && <ErrorBox error={users.error ?? role.error ?? active.error} />}
      {rows.map((u) => (
        <Card key={u.id} style={{ opacity: u.active ? 1 : 0.6 }}>
          <Row style={{ justifyContent: 'space-between' }}>
            <View style={{ flex: 1 }}>
              <Text style={{ fontWeight: '700', color: colors.text }}>{u.email}</Text>
              <Text style={{ fontSize: 12, color: colors.muted }}>#{u.id} · {u.active ? 'active' : 'deactivated'}</Text>
            </View>
            <Switch
              value={u.active}
              disabled={u.id === user.id}
              onValueChange={(v) => active.mutate({ id: u.id, active: v })}
              trackColor={{ true: colors.have }}
            />
          </Row>
          <Row style={{ flexWrap: 'wrap' }}>
            {ROLES.map((r) => (
              <Chip
                key={r.value}
                label={r.label}
                selected={u.role === r.value}
                onPress={u.role === r.value || u.id === user.id ? undefined : () => changeRole(u.id, u.email, r.value)}
              />
            ))}
          </Row>
        </Card>
      ))}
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
