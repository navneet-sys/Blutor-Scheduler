import AudienceMetricsService from '@services/audienceMetrics.service';
import IgAudienceMemberMetricsModel from '@models/igAudienceMemberMetrics.model';
import { SCHEDULER_CONFIG } from '../config';
import { logger } from '../lib/logger';

const metrics = new AudienceMetricsService();

function chunk<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

/**
 * Nightly Audience Intelligence batch pass.
 *
 * Real-time SQS jobs keep each member's component scores fresh; this job does the parts that need
 * the whole-creator distribution or a daily cadence:
 *   1. percentile + rank + category assignment per creator
 *   2. one AudienceScoreSnapshot per member (rising-fan baseline)
 *   3. rising-fan flagging vs the ~30-day-ago snapshot
 *
 * Scoped to creators who actually have materialised metrics (distinct platform_id), so we don't
 * scan every connected Instagram account.
 */
export async function runAudienceScoring(): Promise<string> {
  const snapshotDate = new Date();

  const platformIds = (await IgAudienceMemberMetricsModel.distinct('platform_id')) as unknown[];
  if (!platformIds.length) {
    return 'audience-scoring: no creators with audience metrics yet';
  }

  let processed = 0;
  let failed = 0;
  const batches = chunk(platformIds, SCHEDULER_CONFIG.BATCH_SIZE);
  for (const batch of batches) {
    await Promise.all(
      batch.map(async platformId => {
        try {
          await metrics.runNightlyForPlatform(platformId as any, snapshotDate);
          processed++;
        } catch (err) {
          failed++;
          logger.error(
            `[audience-scoring] platform=${String(platformId)} failed: ${err instanceof Error ? err.message : String(err)}`,
          );
        }
      }),
    );
  }

  return `audience-scoring: creators=${platformIds.length} processed=${processed} failed=${failed}`;
}
