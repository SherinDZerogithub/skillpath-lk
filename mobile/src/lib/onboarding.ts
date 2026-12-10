import * as SecureStore from 'expo-secure-store';

const dismissedKey = (userId: number) => `skillpath.onboarding.dismissed.${userId}`;

export async function getOnboardingDismissed(userId: number): Promise<boolean> {
  try {
    return (await SecureStore.getItemAsync(dismissedKey(userId))) === '1';
  } catch {
    return false;
  }
}

export async function setOnboardingDismissed(userId: number): Promise<void> {
  try {
    await SecureStore.setItemAsync(dismissedKey(userId), '1');
  } catch {
    // A storage failure should never prevent the user from leaving onboarding.
  }
}
