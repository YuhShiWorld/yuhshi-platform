/** The server modules and timed jobs of build session M3 (YuhMarket, YuhStore and YuhWork). Only session M3 writes here (claude/build-split-m1-m5.md); the shared file reads it by itself. */
import { sweepFileChecks } from '../market/file-check-sweep';
import { sweepLicences } from '../market/licences';
import { marketMoneyModule } from '../market/money';
import { licencesModule } from '../modules/licences';
import { sweepOrders } from '../market/orders';
import { sweepWords } from '../market/words';
import { basicPhoneModule, sweepBasicPhones, textBasicPhones } from '../modules/basic-phone';
import { profilesModule } from '../modules/profiles';
import { endModes } from '../profile-mode';
import { marketModule, sweepMarket } from '../modules/market';
import { shopPublicModule } from '../modules/shop-public';
import { storeModule, sweepStore } from '../modules/store';
import { sweepWork, workModule } from '../modules/work';
import { connectModule } from '../store/connect';
import { storeTeamModule } from '../store/team';
import { togetherModule } from '../store/together';
import { coveredWordsModule } from '../modules/covered-words';
import { spaceStatusModule } from '../modules/space-status';
import { sweepViolations } from '../violations';
import type { Lane } from './index';

export const m3: Lane = {
  modules: [marketModule, storeModule, connectModule, storeTeamModule, togetherModule, workModule, shopPublicModule, marketMoneyModule, licencesModule, basicPhoneModule, profilesModule, coveredWordsModule, spaceStatusModule],
  jobs: [
    { name: 'market-licences', every: 300_000, run: (ctx) => sweepLicences(ctx) },
    { name: 'market-previews', every: 60_000, run: sweepMarket },
    { name: 'file-checks', every: 60_000, run: sweepFileChecks },
    { name: 'market-orders', every: 5 * 60_000, run: sweepOrders },
    { name: 'store-apps', every: 60 * 60_000, run: sweepStore },
    { name: 'shop-words', every: 60 * 60_000, run: sweepWords },
    { name: 'basic-phone-texts', every: 60_000, run: textBasicPhones },
    { name: 'basic-phones', every: 60 * 60_000, run: sweepBasicPhones },
    { name: 'profile-modes', every: 60_000, run: endModes },
    { name: 'violations', every: 60_000, run: sweepViolations },
    { name: 'work', every: 5 * 60_000, run: sweepWork },
  ],
};
