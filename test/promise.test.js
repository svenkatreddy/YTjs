'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const ytjs = require('../');

const realFetch = global.fetch;

function mockFetch(body, status) {
  global.fetch = async () => ({
    status: status || 200,
    text: async () => JSON.stringify(body),
  });
}

test.after(() => {
  global.fetch = realFetch;
});

test('getdata returns a promise without a callback', async () => {
  mockFetch({
    kind: 'youtube#videoListResponse',
    items: [{ snippet: { title: 'Promised' }, contentDetails: { duration: 'PT5S' }, statistics: {} }],
  });
  const result = await ytjs('test-key').getdata({ videoId: 'v1' });
  assert.equal(result.title, 'Promised');
});

test('searchAsync resolves with the search result', async () => {
  mockFetch({
    pageInfo: { totalResults: 1 },
    items: [{ id: { videoId: 'v1' }, snippet: { title: 'One' } }],
  });
  const result = await ytjs('test-key').searchAsync({ keyword: 'hello' });
  assert.equal(result.videos[0].videoId, 'v1');
});

test('getComments returns a promise without a callback', async () => {
  mockFetch({
    pageInfo: { resultsPerPage: 1, totalResults: 1 },
    items: [{ snippet: { topLevelComment: { snippet: { textDisplay: 'Hi' } } } }],
  });
  const result = await ytjs('test-key').getComments({ videoId: 'v1' });
  assert.equal(result.items[0].textDisplay, 'Hi');
});

test('validation errors reject the promise', async () => {
  mockFetch({});
  await assert.rejects(ytjs('').getdata({ videoId: 'v1' }), (err) => err.type === 'NO_API_KEY');
  await assert.rejects(ytjs('test-key').search({}), (err) => Boolean(err.type));
});

test('http errors reject the promise', async () => {
  mockFetch({ error: 'nope' }, 500);
  await assert.rejects(ytjs('test-key').getdata({ videoId: 'v1' }), (err) => err.status === 500);
});

test('callbacks still work alongside promises', async () => {
  mockFetch({
    kind: 'youtube#videoListResponse',
    items: [{ snippet: { title: 'Callback' }, contentDetails: { duration: 'PT5S' }, statistics: {} }],
  });
  const result = await new Promise((resolve, reject) => {
    ytjs('test-key').getdata({ videoId: 'v1' }, (err, data) => (err ? reject(err) : resolve(data)));
  });
  assert.equal(result.title, 'Callback');
});
