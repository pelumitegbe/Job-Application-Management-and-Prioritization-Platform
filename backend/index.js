// Vercel entry point for the API (Vercel's Express framework preset).
//
// How Vercel picks the entry point: it takes the FIRST of app, index, server,
// src/app, src/index, src/server (each .js/.cjs/.mjs/.ts/.cts/.mts) whose source
// imports "express". Root files come before src/, and there is no root app.js,
// so this file is always chosen over src/app.js. Vercel logs a "Multiple
// entrypoints found ... Using index.js" warning because src/app.js also
// imports express; that is expected.
//
// The require below is what Vercel's detector looks for; keep it.
// Local development and the Render fallback use src/server.js instead
// (npm run dev / npm start), which this file does not change.
require('express');

module.exports = require('./src/serverless').createServerlessHandler();
