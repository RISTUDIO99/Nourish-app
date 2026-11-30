import { Redirect } from 'expo-router';
import { useAuth } from '@clerk/expo';
import DuoTabs from '@/components/duo/DuoTabs';

export default function DuoTabLayout() {
  const { isLoaded, isSignedIn } = useAuth();
  if (!isLoaded) return null;
  if (!isSignedIn) return <Redirect href="/(auth)/welcome" />;
  return <DuoTabs />;
}
