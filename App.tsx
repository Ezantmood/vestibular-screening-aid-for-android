import { useFonts } from 'expo-font';
import { BeVietnamPro_400Regular } from '@expo-google-fonts/be-vietnam-pro/400Regular';
import { BeVietnamPro_600SemiBold } from '@expo-google-fonts/be-vietnam-pro/600SemiBold';
import { BeVietnamPro_700Bold } from '@expo-google-fonts/be-vietnam-pro/700Bold';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { AuthProvider } from './src/auth/AuthProvider';
import { authRequiredFromBundle } from './src/auth/runtimeConfig';
import { AuthFlow } from './src/ui/auth/AuthFlow';
import EngineeringToolsScreen from './src/ui/screens/EngineeringToolsScreen';

export default function App() {
  const [ready, error] = useFonts({
    VietnamRegular: BeVietnamPro_400Regular,
    VietnamSemiBold: BeVietnamPro_600SemiBold,
    VietnamBold: BeVietnamPro_700Bold,
  });
  if (!ready && !error) return null;
  if (!authRequiredFromBundle()) {
    return (
      <>
        <EngineeringToolsScreen />
        <StatusBar style="auto" />
      </>
    );
  }
  return (
    <AuthProvider>
      <SafeAreaProvider>
        <SafeAreaView style={{ flex: 1 }} edges={['left', 'right', 'bottom']}>
          <AuthFlow />
        </SafeAreaView>
      </SafeAreaProvider>
      <StatusBar style="auto" />
    </AuthProvider>
  );
}
