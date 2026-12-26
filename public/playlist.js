/* The chunk playlist: which chunk is speaking, and what comes next.
 *
 * Kept apart from the page so it can be tested without a browser. Chunk level
 * on purpose: one clock, one highlight, no word timing to drift.
 */
(function (global) {
  'use strict';

  function create(length) {
    return { length: Math.max(0, length | 0), index: 0, playing: false, done: false };
  }

  function start(state) {
    if (!state.length) return { ...state, playing: false, done: true };
    return { ...state, index: 0, playing: true, done: false };
  }

  function next(state) {
    if (!state.playing) return state;
    if (state.index + 1 >= state.length) {
      return { ...state, playing: false, done: true };
    }
    return { ...state, index: state.index + 1 };
  }

  function pause(state) {
    return { ...state, playing: false };
  }

  function resume(state) {
    if (state.done || !state.length) return state;
    return { ...state, playing: true };
  }

  function progress(state) {
    if (!state.length) return 0;
    return Math.min(1, (state.index + (state.done ? 1 : 0)) / state.length);
  }

  global.Playlist = { create, start, next, pause, resume, progress };
})(typeof window !== 'undefined' ? window : globalThis);
