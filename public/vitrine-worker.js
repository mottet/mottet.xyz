'use strict';

// The house thinks here, so the page keeps moving while it looks ahead.
importScripts('vitrine-rules.js?v=vitrine-2');
self.onmessage = event => {
  const { state, level } = event.data;
  self.postMessage(VitrineRules.choosePlace(state, level));
};
