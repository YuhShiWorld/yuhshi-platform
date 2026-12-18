import { configure } from '@testing-library/react';

// Screens load in parts (lazy chunks, the outbox, the sample server). On a busy machine running every package's tests at
// once, a screen could take more than Testing Library's 1 second to appear (seen 2026-12-18: YuhEvents and YuhWallet
// found nothing in a full run, then passed alone). Waiting up to 5 seconds keeps the checks about behaviour, not load.
configure({ asyncUtilTimeout: 5000 });
