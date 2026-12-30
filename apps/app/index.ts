// First: the phone may start YuhShi only for this.
import './src/alert-task';
import './src/calls/phone-media';
import { registerRootComponent } from 'expo';
import { listenToLoader } from './src/kept-parts';
import { App } from './src/App';

// Before anything asks for a part of YuhShi.
listenToLoader();
// The device platform is the default; tests pass their own.
registerRootComponent(App as () => ReturnType<typeof App>);
