import type { ArchiveDetail } from './archive-api.service';

type Metrics = ArchiveDetail['approvedMetrics'];

export function endedCampaignMetrics(metrics: Metrics): Metrics {
  const positive = metrics.values.filter(({key,value}) => {
    const number = Number(value);
    if (!/^\d+(?:\.\d+)?$/.test(value) || !Number.isFinite(number) || number <= 0) return false;
    return (key !== 'supporters' && key !== 'ambassadors') || Number.isSafeInteger(number);
  });
  const raised = positive.find(metric => metric.key === 'raised');
  const target = positive.find(metric => metric.key === 'target');
  const comparable = raised && target && raised.unit !== 'unresolved' &&
    raised.unit === target.unit && raised.currency === target.currency;
  return {
    ...metrics,
    values: positive.filter(({key}) => key === 'raised' || key === 'supporters' || key === 'ambassadors' ||
      (key === 'target' && !!comparable)),
    progress: comparable ? metrics.progress : null,
    progressExact: comparable ? metrics.progressExact : null,
    fill: comparable ? metrics.fill : null,
    sourceProgress: comparable ? metrics.sourceProgress : null,
  };
}
