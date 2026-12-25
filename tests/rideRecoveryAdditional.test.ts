import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_OFF_COURSE_METERS,
  GPS_STALE_MS,
  GPS_WEAK_ACCURACY_METERS,
  bearingDegrees,
  closestPointOnSegment,
  compassHeadingLabel,
  evaluateRideProgress,
} from '../src/lib/offlinePacks.ts';
import type { LatLng } from '../src/types.ts';

const NOW = 1_735_152_000_000;
const TRACK: LatLng[] = [
  { lat: 34.0, lng: -112.8 },
  { lat: 34.05, lng: -112.8 },
  { lat: 34.1, lng: -112.8 },
];
const OFF_COURSE_EAST: LatLng = { lat: 34.05, lng: -112.795 }; // ~460 m east of track
const ON_COURSE: LatLng = { lat: 34.05, lng: -112.8 };

function assertClearedMetrics(
  res: ReturnType<typeof evaluateRideProgress>,
  label?: string,
): void {
  assert.equal(res.isOffCourse, false, label);
  assert.equal(res.crossTrackKm, null, label);
  assert.equal(res.crossTrackMeters, null, label);
  assert.equal(res.nearestTrackPoint, null, label);
  assert.equal(res.bearingToTrackDeg, null, label);
  assert.equal(res.cardinalDirection, null, label);
  assert.equal(res.distanceToNextWaypointKm, null, label);
  assert.equal(res.nextWaypointIndex, 0, label);
  assert.equal(res.progressPercent, 0, label);
}

test('RM-301: GPS_STALE_MS boundary allows exact limit and suppresses cues and geometry 1ms past limit', () => {
  const atLimit = evaluateRideProgress({
    position: OFF_COURSE_EAST,
    accuracyMeters: 8,
    fixTimestampMs: NOW - GPS_STALE_MS,
    nowMs: NOW,
    trackPoints: TRACK,
    waypoints: TRACK,
  });
  assert.equal(atLimit.gpsStatus, 'ok');
  assert.equal(atLimit.isOffCourse, true);
  assert.equal(atLimit.recoveryHint, null);
  assert.ok(atLimit.crossTrackMeters !== null && atLimit.crossTrackMeters > DEFAULT_OFF_COURSE_METERS);
  assert.ok(atLimit.nearestTrackPoint !== null);
  assert.equal(atLimit.cardinalDirection, 'W');

  const pastLimit = evaluateRideProgress({
    position: OFF_COURSE_EAST,
    accuracyMeters: 8,
    fixTimestampMs: NOW - GPS_STALE_MS - 1,
    nowMs: NOW,
    trackPoints: TRACK,
    waypoints: TRACK,
  });
  assert.equal(pastLimit.gpsStatus, 'stale');
  assertClearedMetrics(pastLimit, 'stale past limit');
  assert.ok(pastLimit.recoveryHint?.includes('30 seconds'));
});

test('RM-301: GPS_WEAK_ACCURACY_METERS boundary allows exact limit and suppresses cues and geometry 1m past limit', () => {
  const atLimit = evaluateRideProgress({
    position: OFF_COURSE_EAST,
    accuracyMeters: GPS_WEAK_ACCURACY_METERS,
    fixTimestampMs: NOW - 1000,
    nowMs: NOW,
    trackPoints: TRACK,
    waypoints: TRACK,
  });
  assert.equal(atLimit.gpsStatus, 'ok');
  assert.equal(atLimit.isOffCourse, true);
  assert.ok(atLimit.nearestTrackPoint !== null);
  assert.equal(atLimit.cardinalDirection, 'W');

  const pastLimit = evaluateRideProgress({
    position: OFF_COURSE_EAST,
    accuracyMeters: GPS_WEAK_ACCURACY_METERS + 1,
    fixTimestampMs: NOW - 1000,
    nowMs: NOW,
    trackPoints: TRACK,
    waypoints: TRACK,
  });
  assert.equal(pastLimit.gpsStatus, 'weak_accuracy');
  assertClearedMetrics(pastLimit, 'weak past limit');
  assert.ok(pastLimit.recoveryHint?.toLowerCase().includes('weak'));
});

test('RM-301: stale status takes precedence over weak accuracy', () => {
  const result = evaluateRideProgress({
    position: OFF_COURSE_EAST,
    accuracyMeters: GPS_WEAK_ACCURACY_METERS + 100,
    fixTimestampMs: NOW - GPS_STALE_MS - 5000,
    nowMs: NOW,
    trackPoints: TRACK,
    waypoints: TRACK,
  });
  assert.equal(result.gpsStatus, 'stale');
  assertClearedMetrics(result, 'stale over weak');
  assert.ok(result.recoveryHint?.toLowerCase().includes('retry gps'));
});

test('RM-301: offCourseThresholdMeters uses strict greater-than comparison', () => {
  const baseline = evaluateRideProgress({
    position: OFF_COURSE_EAST,
    accuracyMeters: 5,
    fixTimestampMs: NOW,
    nowMs: NOW,
    trackPoints: TRACK,
    waypoints: TRACK,
    offCourseThresholdMeters: DEFAULT_OFF_COURSE_METERS,
  });
  assert.ok(baseline.crossTrackMeters !== null && baseline.crossTrackMeters > DEFAULT_OFF_COURSE_METERS);

  const exact = evaluateRideProgress({
    position: OFF_COURSE_EAST,
    accuracyMeters: 5,
    fixTimestampMs: NOW,
    nowMs: NOW,
    trackPoints: TRACK,
    waypoints: TRACK,
    offCourseThresholdMeters: baseline.crossTrackMeters,
  });
  assert.equal(exact.isOffCourse, false);

  const oneMeterOver = evaluateRideProgress({
    position: OFF_COURSE_EAST,
    accuracyMeters: 5,
    fixTimestampMs: NOW,
    nowMs: NOW,
    trackPoints: TRACK,
    waypoints: TRACK,
    offCourseThresholdMeters: baseline.crossTrackMeters - 1,
  });
  assert.equal(oneMeterOver.isOffCourse, true);
});

test('RM-301: non-finite or out-of-range position coordinates report lost and clear all guidance metrics', () => {
  const badPositions: LatLng[] = [
    { lat: Number.NaN, lng: -112.8 },
    { lat: 34.05, lng: Number.POSITIVE_INFINITY },
    { lat: Number.NEGATIVE_INFINITY, lng: -112.8 },
    { lat: 90.001, lng: -112.8 },
    { lat: -90.001, lng: -112.8 },
    { lat: 34.05, lng: 180.001 },
    { lat: 34.05, lng: -180.001 },
  ];

  for (const position of badPositions) {
    const res = evaluateRideProgress({
      position,
      accuracyMeters: 5,
      fixTimestampMs: NOW,
      nowMs: NOW,
      trackPoints: TRACK,
      waypoints: TRACK,
    });
    assert.equal(res.gpsStatus, 'lost');
    assertClearedMetrics(res);
    assert.ok(res.recoveryHint && res.recoveryHint.length > 0);
  }
});

test('RM-301: valid lat/lng boundaries and zero accuracy remain accepted', () => {
  const validBoundaries: LatLng[] = [
    { lat: 90, lng: -180 },
    { lat: -90, lng: 180 },
  ];
  for (const position of validBoundaries) {
    const res = evaluateRideProgress({
      position,
      accuracyMeters: 0,
      fixTimestampMs: NOW,
      nowMs: NOW,
      trackPoints: TRACK,
      waypoints: TRACK,
    });
    assert.equal(res.gpsStatus, 'ok');
    assert.ok(res.crossTrackMeters !== null);
    assert.ok(res.nearestTrackPoint !== null);
  }
});

test('RM-301: full loss-and-recovery transition sequence produces no sticky state', () => {
  const steps = [
    {
      label: 'initial on-course',
      input: { position: ON_COURSE, accuracyMeters: 6, fixTimestampMs: NOW },
      status: 'ok',
      offCourse: false,
    },
    {
      label: 'signal lost',
      input: { position: null, accuracyMeters: null, fixTimestampMs: null },
      status: 'lost',
      offCourse: false,
    },
    {
      label: 'stale off-course fix after loss',
      input: { position: OFF_COURSE_EAST, accuracyMeters: 6, fixTimestampMs: NOW - GPS_STALE_MS - 10_000 },
      status: 'stale',
      offCourse: false,
    },
    {
      label: 'weak off-course fix during reacquisition',
      input: { position: OFF_COURSE_EAST, accuracyMeters: 300, fixTimestampMs: NOW - 2000 },
      status: 'weak_accuracy',
      offCourse: false,
    },
    {
      label: 'fresh off-course recovery fix',
      input: { position: OFF_COURSE_EAST, accuracyMeters: 8, fixTimestampMs: NOW - 1000 },
      status: 'ok',
      offCourse: true,
    },
    {
      label: 'back on course',
      input: { position: ON_COURSE, accuracyMeters: 5, fixTimestampMs: NOW },
      status: 'ok',
      offCourse: false,
    },
  ] as const;

  for (const step of steps) {
    const res = evaluateRideProgress({
      ...step.input,
      nowMs: NOW,
      trackPoints: TRACK,
      waypoints: TRACK,
    });
    assert.equal(res.gpsStatus, step.status, step.label);
    assert.equal(res.isOffCourse, step.offCourse, step.label);
    if (step.status !== 'ok') {
      assertClearedMetrics(res, step.label);
    }
    if (step.offCourse) {
      assert.equal(res.cardinalDirection, 'W', step.label);
      assert.ok(res.nearestTrackPoint !== null, step.label);
    }
  }
});

test('RM-301: empty trackPoints preserve gps health warnings and clear geometry metrics', () => {
  const fresh = evaluateRideProgress({
    position: ON_COURSE,
    accuracyMeters: 10,
    fixTimestampMs: NOW - 1000,
    nowMs: NOW,
    trackPoints: [],
    waypoints: [],
  });
  assert.equal(fresh.gpsStatus, 'ok');
  assert.equal(fresh.isOffCourse, false);
  assert.equal(fresh.crossTrackMeters, null);
  assert.equal(fresh.bearingToTrackDeg, null);
  assert.equal(fresh.distanceToNextWaypointKm, null);
  assert.equal(fresh.recoveryHint, 'No track points loaded for this ride.');

  const stale = evaluateRideProgress({
    position: ON_COURSE,
    accuracyMeters: 10,
    fixTimestampMs: NOW - GPS_STALE_MS - 1000,
    nowMs: NOW,
    trackPoints: [],
    waypoints: [],
  });
  assert.equal(stale.gpsStatus, 'stale');
  assert.equal(stale.isOffCourse, false);
  assert.ok(stale.recoveryHint?.includes('30 seconds'));

  const weak = evaluateRideProgress({
    position: ON_COURSE,
    accuracyMeters: 250,
    fixTimestampMs: NOW - 1000,
    nowMs: NOW,
    trackPoints: [],
    waypoints: [],
  });
  assert.equal(weak.gpsStatus, 'weak_accuracy');
  assert.equal(weak.isOffCourse, false);
  assert.ok(weak.recoveryHint?.toLowerCase().includes('weak'));
});

test('RM-301: single-point track and empty waypoints fallback compute valid recovery metrics', () => {
  const single = evaluateRideProgress({
    position: OFF_COURSE_EAST,
    accuracyMeters: 5,
    fixTimestampMs: NOW,
    nowMs: NOW,
    trackPoints: [ON_COURSE],
    waypoints: [],
  });
  assert.equal(single.gpsStatus, 'ok');
  assert.equal(single.isOffCourse, true);
  assert.equal(single.progressPercent, 0);
  assert.equal(single.nextWaypointIndex, 0);
  assert.equal(single.cardinalDirection, 'W');
  assert.ok((single.crossTrackMeters ?? 0) > 300);
  assert.ok(single.distanceToNextWaypointKm !== null && single.distanceToNextWaypointKm > 0);
});

test('RM-301: negative or non-finite accuracy and future or non-finite timestamps report lost', () => {
  const invalidCases = [
    { label: 'negative accuracy', accuracyMeters: -0.1, fixTimestampMs: NOW },
    { label: 'NaN accuracy', accuracyMeters: Number.NaN, fixTimestampMs: NOW },
    { label: 'Infinity accuracy', accuracyMeters: Number.POSITIVE_INFINITY, fixTimestampMs: NOW },
    { label: '-Infinity accuracy', accuracyMeters: Number.NEGATIVE_INFINITY, fixTimestampMs: NOW },
    { label: 'future timestamp', accuracyMeters: 8, fixTimestampMs: NOW + 1 },
    { label: 'NaN timestamp', accuracyMeters: 8, fixTimestampMs: Number.NaN },
    { label: 'Infinity timestamp', accuracyMeters: 8, fixTimestampMs: Number.POSITIVE_INFINITY },
    { label: '-Infinity timestamp', accuracyMeters: 8, fixTimestampMs: Number.NEGATIVE_INFINITY },
    { label: 'stale timestamp with negative accuracy', accuracyMeters: -5, fixTimestampMs: NOW - GPS_STALE_MS - 1000 },
    { label: 'future timestamp with weak accuracy', accuracyMeters: GPS_WEAK_ACCURACY_METERS + 50, fixTimestampMs: NOW + 5000 },
  ];

  for (const tc of invalidCases) {
    const res = evaluateRideProgress({
      position: OFF_COURSE_EAST,
      accuracyMeters: tc.accuracyMeters,
      fixTimestampMs: tc.fixTimestampMs,
      nowMs: NOW,
      trackPoints: TRACK,
      waypoints: TRACK,
    });
    assert.equal(res.gpsStatus, 'lost', tc.label);
    assertClearedMetrics(res, tc.label);
    assert.ok(res.recoveryHint && res.recoveryHint.toLowerCase().includes('unavailable'), tc.label);
  }
});

test('RM-301: omitted or null optional accuracy/timestamp remain compatible', () => {
  const omitted = evaluateRideProgress({
    position: ON_COURSE,
    nowMs: NOW,
    trackPoints: TRACK,
    waypoints: TRACK,
  });
  assert.equal(omitted.gpsStatus, 'ok');
  assert.equal(omitted.isOffCourse, false);
  assert.equal(omitted.recoveryHint, null);

  const nullOpt = evaluateRideProgress({
    position: ON_COURSE,
    accuracyMeters: null,
    fixTimestampMs: null,
    nowMs: NOW,
    trackPoints: TRACK,
    waypoints: TRACK,
  });
  assert.equal(nullOpt.gpsStatus, 'ok');
  assert.equal(nullOpt.isOffCourse, false);
  assert.equal(nullOpt.recoveryHint, null);
});

test('RM-301: closestPointOnSegment clamps endpoints, handles degenerate segments, and projects interior points', () => {
  const a: LatLng = { lat: 34.0, lng: -112.8 };
  const b: LatLng = { lat: 34.1, lng: -112.8 };

  const beforeStart = closestPointOnSegment({ lat: 33.95, lng: -112.8 }, a, b);
  assert.deepEqual(beforeStart.nearest, a);
  assert.ok(beforeStart.distanceKm > 5);

  const afterEnd = closestPointOnSegment({ lat: 34.15, lng: -112.8 }, a, b);
  assert.deepEqual(afterEnd.nearest, b);
  assert.ok(afterEnd.distanceKm > 5);

  const interior = closestPointOnSegment({ lat: 34.05, lng: -112.79 }, a, b);
  assert.ok(Math.abs(interior.nearest.lat - 34.05) < 1e-4);
  assert.ok(Math.abs(interior.nearest.lng - -112.8) < 1e-6);

  const degenerate = closestPointOnSegment({ lat: 34.01, lng: -112.8 }, a, a);
  assert.deepEqual(degenerate.nearest, a);
  assert.ok(Number.isFinite(degenerate.distanceKm) && degenerate.distanceKm > 1);
});

test('RM-301: bearingDegrees and compassHeadingLabel handle cardinal bearings and 360-degree wrap', () => {
  const origin: LatLng = { lat: 34.0, lng: -112.0 };
  assert.equal(compassHeadingLabel(bearingDegrees(origin, { lat: 34.1, lng: -112.0 })), 'N');
  assert.equal(compassHeadingLabel(bearingDegrees(origin, { lat: 34.0, lng: -111.9 })), 'E');
  assert.equal(compassHeadingLabel(bearingDegrees(origin, { lat: 33.9, lng: -112.0 })), 'S');
  assert.equal(compassHeadingLabel(bearingDegrees(origin, { lat: 34.0, lng: -112.1 })), 'W');
  assert.equal(compassHeadingLabel(0), 'N');
  assert.equal(compassHeadingLabel(359.9), 'N');
  assert.equal(compassHeadingLabel(-90), 'W');
});
