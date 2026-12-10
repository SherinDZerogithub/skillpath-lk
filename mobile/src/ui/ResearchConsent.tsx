import { Alert, Switch, View } from 'react-native';
import * as Linking from 'expo-linking';

import type { Profile, PublicConfig } from '@/api/types';
import { Button, P, Row } from '@/ui/components';
import { colors } from '@/ui/theme';

/** True when the student has consented to the information sheet version currently in force. */
export function hasCurrentConsent(profile: Profile | undefined, config: PublicConfig | undefined): boolean {
  return !!profile?.research_consent && !!config && profile.research_consent_version === config.research_consent_version;
}

/** The research_consent field to PATCH: only present when the student changed it. */
export function consentPatch(value: boolean, profile: Profile | undefined, config: PublicConfig | undefined) {
  return value !== hasCurrentConsent(profile, config) ? { research_consent: value } : {};
}

export function ResearchConsent({ profile, config, value, onChange, label }: {
  profile: Profile | undefined;
  config: PublicConfig | undefined;
  value: boolean;
  onChange: (value: boolean) => void;
  label: string;
}) {
  const infoUrl = config?.research_info_url || null;
  const current = hasCurrentConsent(profile, config);
  // Without an information sheet consent can't be given, but an existing consent can always be withdrawn.
  const disabled = !infoUrl && !current;
  const sheetChanged = !!infoUrl && !!profile?.research_consent_version && profile.research_consent_version !== config?.research_consent_version;

  const openSheet = () => {
    if (!infoUrl) return;
    Linking.openURL(infoUrl).catch(() =>
      Alert.alert("Couldn't open the information sheet", `Open this link in your browser: ${infoUrl}`));
  };

  return (
    <View style={{ gap: 8 }}>
      <Row style={{ justifyContent: 'space-between' }}>
        <P style={{ flex: 1 }}>{label}</P>
        <Switch
          value={value}
          disabled={disabled}
          onValueChange={(next) => onChange(infoUrl ? next : false)}
          trackColor={{ true: colors.primary }}
          accessibilityLabel="Research consent"
          accessibilityHint={disabled
            ? "Unavailable until the research information sheet is published."
            : 'Agree or withdraw agreement for your anonymised data to be used in the research study.'}
        />
      </Row>
      {!!infoUrl && (
        <Button small title="Read the information sheet" variant="ghost" icon="open-outline"
          accessibilityRole="link" accessibilityLabel="Read the research information sheet" onPress={openSheet} style={{ alignSelf: 'flex-start' }} />
      )}
      {config && !infoUrl && (
        <P small style={{ color: colors.progress }}>The research information sheet isn't available yet, so consent can't be given.</P>
      )}
      {current && value && profile?.research_consent_at && (
        <P small muted>You agreed on {new Date(profile.research_consent_at).toLocaleDateString()} (information sheet {profile.research_consent_version}).</P>
      )}
      {sheetChanged && !current && (
        <P small style={{ color: colors.progress }}>The information sheet has changed. Please read it and confirm again.</P>
      )}
    </View>
  );
}
