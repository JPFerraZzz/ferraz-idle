'use strict';

// Automatic breaks: idle for a random period, stop for a while, then resume.
// Durations are drawn to the second on every cycle, so they don't repeat.

const crypto = require('crypto');

const MINUTE = 60_000;

const DEFAULTS = { workMin: 120, workMax: 180, pauseMin: 10, pauseMax: 20 }; // minutes

function readRanges(env) {
  const num = (name, fallback) => {
    const v = Number(env[name]);
    return Number.isFinite(v) && v > 0 && v <= 24 * 60 ? v : fallback;
  };
  const range = (minName, maxName, min, max) => {
    const a = num(minName, min);
    const b = num(maxName, max);
    return [Math.min(a, b), Math.max(a, b)];
  };
  return {
    work: range('WORK_MIN_MINUTES', 'WORK_MAX_MINUTES', DEFAULTS.workMin, DEFAULTS.workMax),
    pause: range('PAUSE_MIN_MINUTES', 'PAUSE_MAX_MINUTES', DEFAULTS.pauseMin, DEFAULTS.pauseMax),
  };
}

function createPauser({
  ranges,
  onChange,
  now = Date.now,
  randomInt = crypto.randomInt,
  setTimer = setTimeout,
  clearTimer = clearTimeout,
  log = console.log,
}) {
  let timer = null;
  let resting = false;
  let until = 0; // end of the current period (work or break)

  const draw = ([min, max]) => randomInt(Math.round(min * MINUTE / 1000), Math.round(max * MINUTE / 1000) + 1) * 1000;

  function begin(rest) {
    resting = rest;
    const ms = draw(rest ? ranges.pause : ranges.work);
    until = now() + ms;
    timer = setTimer(() => {
      begin(!rest);
      onChange();
    }, ms);
    const minutes = (ms / MINUTE).toFixed(1);
    log(rest ? `Break for ${minutes} min.` : `Idling. Next break in ${minutes} min.`);
  }

  return {
    // Starts the cycle if it isn't running. Changing games does not restart it.
    start() {
      if (!timer) begin(false);
    },
    stop() {
      clearTimer(timer);
      timer = null;
      resting = false;
      until = 0;
    },
    get resting() {
      return resting;
    },
    get until() {
      return until;
    },
  };
}

module.exports = { createPauser, readRanges };
