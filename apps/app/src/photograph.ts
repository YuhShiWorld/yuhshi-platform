/** Taking a photo or video with the phone's own camera (rule "permissions"): why first, then the phone's question. Browsers open their own camera and ask nothing here. */
import { Platform } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { mayStart } from './permissions';

export const mayPhotograph = async (): Promise<boolean> => Platform.OS === 'web' || ((await mayStart('photo')) && (await ImagePicker.requestCameraPermissionsAsync()).granted);
