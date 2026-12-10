'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const http = require('http');
const path = require('path');
const util = require('util');
const axios = require('axios');

const createApiEndpoint = require('../nodes/utils/createApiEndpoint');
const { createTestRed } = require('./helpers/createTestRed');

const root = process.cwd();

// Dummy values only; the assertions check that they never reach the logs.
const DUMMY_PASSWORD = 'dummy-password-7f3a';
const DUMMY_COOKIE = 'SESSdummy=cookie-9c1e';
const DUMMY_TOKEN = 'dummytoken0123456789abcdef012345';

function captureConsole(t, method) {
	const original = console[method];
	const lines = [];
	console[method] = (...args) => lines.push(util.format(...args));
	t.after(() => {
		console[method] = original;
	});
	return lines;
}

test('dropdown endpoint logs a redacted summary, not the request body or cookie', async (t) => {
	// Local server that rejects every request, so axios throws a real AxiosError
	// carrying the request config (body and headers).
	const server = http.createServer((req, res) => {
		req.resume();
		res.writeHead(401, { 'Content-Type': 'application/json' });
		res.end('["Wrong username or password"]');
	});
	await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
	t.after(() => server.close());
	const { port } = server.address();

	const RED = createTestRed({
		credentials: { cfg: { username: 'dummy-user', password: DUMMY_PASSWORD } },
	});
	createApiEndpoint(RED, {
		endpoint: '/klicktipp/tags',
		fetchFunction: (username, password) =>
			axios.post(
				`http://127.0.0.1:${port}/account/login`,
				new URLSearchParams({ username, password }),
				{ headers: { Cookie: DUMMY_COOKIE } },
			),
	});

	const errors = captureConsole(t, 'error');
	const route = RED.__test.adminGetRoutes.find((r) => r.path === '/klicktipp/tags');
	const res = RED.__test.createResponseRecorder();
	await route.handlers.at(-1)({ headers: { 'config-id': 'cfg' } }, res);

	assert.equal(res.statusCode, 500);
	assert.equal(errors.length, 1);
	const logged = errors[0];
	assert.ok(!logged.includes(DUMMY_PASSWORD), 'password must not be logged');
	assert.ok(!logged.includes('cookie-9c1e'), 'session cookie must not be logged');
	assert.match(logged, /\/klicktipp\/tags/);
	assert.match(logged, /401/);
});

test('webhook trigger never writes its token to the log or warnings', () => {
	const RED = createTestRed({ httpNodeRoot: '/root' });
	require(path.join(root, 'nodes/triggers/klicktipp-webhook-trigger.js'))(RED);

	const node = RED.__test.instantiate('klicktipp-webhook-trigger', {
		token: DUMMY_TOKEN,
		authentication: 'yes',
		authParameterKey: 'Authorization',
		credentials: { authParameterValue: 'secret' },
	});

	const handler = RED.__test.httpRoutes[0].handler;
	handler({ body: { Authorization: 'wrong' } }, RED.__test.createResponseRecorder());

	const emptyRED = createTestRed();
	require(path.join(root, 'nodes/triggers/klicktipp-webhook-trigger.js'))(emptyRED);
	const emptyNode = emptyRED.__test.instantiate('klicktipp-webhook-trigger', {
		token: DUMMY_TOKEN,
		authentication: 'yes',
		credentials: { authParameterValue: '' },
	});
	emptyRED.__test.httpRoutes[0].handler({ body: {} }, emptyRED.__test.createResponseRecorder());

	const output = [
		...node.logHistory,
		...node.warnHistory,
		...emptyNode.logHistory,
		...emptyNode.warnHistory,
	];
	assert.ok(output.length >= 4);
	for (const line of output) {
		assert.ok(!line.includes(DUMMY_TOKEN), `token leaked in: ${line}`);
	}
	assert.match(node.logHistory[0], /webhook token [0-9a-f]{8}\)/);
	// The route itself still uses the full token.
	assert.equal(node.webhookUrl, `/root/klicktipp-webhook/${DUMMY_TOKEN}`);
});

test('editor generates the webhook token from a secure random source', () => {
	const html = fs.readFileSync(
		path.join(root, 'nodes/triggers/klicktipp-webhook-trigger.html'),
		'utf8',
	);
	assert.ok(!html.includes('Math.random'), 'Math.random must not be used for tokens');
	assert.match(html, /crypto\.getRandomValues\(tokenBytes\)/);
	assert.match(html, /new Uint8Array\(16\)/);
});
