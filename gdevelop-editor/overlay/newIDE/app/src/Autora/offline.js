// @flow
import axios from 'axios';

/**
 * Autora's games have no shop, courses, awards or account, so nothing is asked of GDevelop's servers. Every one of its
 * services makes its own copy of axios when it loads, with these defaults: this is loaded first (patches.mjs, index.js).
 * The answer is "no such thing" (404), which GDevelop takes as there being none and does not ask for again.
 */
const ask = axios.defaults.adapter;
const THEIRS = /(^|\.)(gdevelop\.io|gdevelop-app\.com|gd\.games|liluo\.io)$/;

axios.defaults.adapter = (config: any) => {
  const { hostname } = new URL(config.url, window.location.href);
  if (!THEIRS.test(hostname)) return ask(config);
  const error: any = new Error('Autora has no GDevelop services');
  error.config = config;
  error.response = { status: 404, statusText: 'Not Found', data: {}, headers: {}, config };
  return Promise.reject(error);
};
