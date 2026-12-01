import { registerRootComponent } from 'expo';
import { App } from './src/App';

// The device platform is the default; tests pass their own.
registerRootComponent(App as () => ReturnType<typeof App>);
