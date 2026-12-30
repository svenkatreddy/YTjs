'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const ytjs = require('../');

const realFetch = global.fetch;
let calls = [];
let handler = null;

function mockFetch(fn) {
  calls = [];
  handler = fn;
  global.fetch = async (url) => {
    calls.push(String(url));
    const result = handler(String(url));
    return {
      status: result.status || 200,
      text: async () => (typeof result.body === 'string' ? result.body : JSON.stringify(result.body)),
    };
  };
}

test.after(() => {
  global.fetch = realFetch;
});

function call(method, options, client) {
  return new Promise((resolve) => {
    (client || ytjs('test-key'))[method](options, (err, result) => resolve({ err, result }));
  });
}

test('getdata maps a mocked videos response', async () => {
  mockFetch(() => ({
    body: {
      kind: 'youtube#videoListResponse',
      items: [{
        snippet: {
          title: 'A title',
          channelTitle: 'A channel',
          thumbnails: { default: { url: 'https://example.test/d.jpg' } },
        },
        contentDetails: { duration: 'PT1M30S' },
        statistics: { viewCount: '42' },
      }],
    },
  }));
  const { err, result } = await call('getdata', { videoId: 'abc 123' });
  assert.equal(err, null);
  assert.equal(result.title, 'A title');
  assert.equal(result.viewCount, '42');
  assert.equal(result.mins, 1);
  assert.equal(result.secs, 30);
  assert.equal(result.dthumbnail, 'https://example.test/d.jpg');
  assert.match(calls[0], /videos\?id=abc%20123/);
  assert.match(calls[0], /key=test-key/);
});

test('getdata without an api key errors without a request', async () => {
  mockFetch(() => ({ body: {} }));
  const { err } = await call('getdata', { videoId: 'x' }, ytjs(''));
  assert.equal(err.type, 'NO_API_KEY');
  assert.equal(calls.length, 0);
});

test('getdata with no items returns not found instead of crashing', async () => {
  mockFetch(() => ({ body: { kind: 'youtube#videoListResponse', items: [] } }));
  const { err } = await call('getdata', { videoId: 'missing' });
  assert.equal(err.type, 'NOT_FOUND');
});

test('search sends the keyword and maps videos', async () => {
  mockFetch(() => ({
    body: {
      kind: 'youtube#searchListResponse',
      pageInfo: { totalResults: 1 },
      nextPageToken: 'next-token',
      items: [{ id: { videoId: 'v1' }, snippet: { title: 'One' } }],
    },
  }));
  const client = ytjs('test-key');
  const { err, result } = await call('search', { keyword: 'hello world' }, client);
  assert.equal(err, null);
  assert.equal(result.videos[0].videoId, 'v1');
  assert.equal(result.nextPageToken, 'next-token');
  assert.match(calls[0], /q=hello%20world/);
});

test('search detailed fills each video in order', async () => {
  mockFetch((url) => {
    if (url.includes('/search?')) {
      return {
        body: {
          pageInfo: { totalResults: 2 },
          items: [
            { id: { videoId: 'v1' }, snippet: { title: 'One' } },
            { id: { videoId: 'v2' }, snippet: { title: 'Two' } },
          ],
        },
      };
    }
    const id = new URL(url).searchParams.get('id');
    return {
      body: {
        kind: 'youtube#videoListResponse',
        items: [{ snippet: { title: 'Detail ' + id }, contentDetails: { duration: 'PT5S' }, statistics: {} }],
      },
    };
  });
  const { err, result } = await call('search', { keyword: 'x', type: 'detailed' });
  assert.equal(err, null);
  assert.deepEqual(result.videos.map((v) => v.title), ['Detail v1', 'Detail v2']);
});

test('getComments maps mocked comment threads', async () => {
  mockFetch(() => ({
    body: {
      pageInfo: { resultsPerPage: 1, totalResults: 1 },
      items: [{ snippet: { topLevelComment: { snippet: { textDisplay: 'Nice' } } } }],
    },
  }));
  const { err, result } = await call('getComments', { videoId: 'v1' });
  assert.equal(err, null);
  assert.equal(result.items[0].textDisplay, 'Nice');
  assert.match(calls[0], /maxResults=25/);
});

test('http errors reach the callback', async () => {
  mockFetch(() => ({ status: 403, body: 'forbidden' }));
  const { err } = await call('getdata', { videoId: 'v1' });
  assert.equal(err.status, 403);
});

test('getRelatedVideos still builds the legacy request', async () => {
  mockFetch(() => ({
    body: {
      pageInfo: { totalResults: 1 },
      items: [{ id: { videoId: 'v9' }, snippet: { title: 'Related' } }],
    },
  }));
  const { err, result } = await call('getRelatedVideos', { videoId: 'v1' });
  assert.equal(err, null);
  assert.equal(result.videos[0].videoId, 'v9');
  assert.match(calls[0], /relatedToVideoId=v1/);
});

test('a throwing callback runs once, not again as a failure', async () => {
  // In a child process, because the consumer error should surface
  // as an unhandled rejection, which the test runner would
  // otherwise report as a failure of this test itself.
  const { execFile } = require('node:child_process');
  const path = require('node:path');
  const body = JSON.stringify({
    kind: 'youtube#videoListResponse',
    items: [{ snippet: { title: 'One' }, contentDetails: { duration: 'PT5S' }, statistics: {} }],
  });
  const script = [
    'global.fetch = async () => ({ status: 200, text: async () => ' + JSON.stringify(body) + ' });',
    'let count = 0;',
    "process.on('exit', () => console.log('count=' + count));",
    'require(' + JSON.stringify(path.join(__dirname, '..')) + ")('test-key')",
    "  .getdata({ videoId: 'v1' }, () => { count += 1; throw new Error('consumer bug'); });",
  ].join('\n');
  const { stdout, stderr } = await new Promise((resolve) => {
    execFile(process.execPath, ['-e', script], (err, stdout, stderr) => {
      resolve({ err, stdout, stderr });
    });
  });
  assert.match(stdout, /count=1/);
  assert.match(stderr, /consumer bug/);
});
