# npm 11.21.3: How the Client Sends Approvals and Rejections

*Evidence note for M5 S3. Collected on 2026-12-27 by Claude Code, on Windows 11 with Node.js 24.23.0. It is no independent review.*

This note is about **the npm client only**. It says what version 11.21.3 sends, how often, and when it reports success. It says nothing about what npm's registry does. No request of this work reached npm's staging service. npm's registry was only read: the package, its metadata, and npm's public signing keys.

It supports section 19.11 of the [release plan](./M5_S3_RELEASE_READINESS_PLAN.md). It changes no policy: strict quarantine of the affected release stays the default for an `UNKNOWN` approval request, and it says nothing about approvals in other versions.

Each statement has one of three labels:

- **[Source]**: read in the source of the package below.
- **[Simulated]**: observed with a stand-in for the registry on `127.0.0.1`.
- **[Unverified]**: not established by either.

## 1. Results

| Question | `npm stage approve` (`POST`) | `npm stage reject` (`DELETE`) | Label |
| --- | --- | --- | --- |
| Repeated by the client after HTTP 408, 420, 429, or 5xx? | No | Yes, 2 more times by default | [Source]; [Simulated] for 408, 429, 500, 503 |
| Repeated after a lost connection or a timeout? | No | Yes, 2 more times by default | [Source], [Simulated] |
| Sent again with the second factor? | Yes, once | Yes, once; that request is then repeated after errors as above | [Source], [Simulated] with a typed code; web login by source only |
| Redirect 307 or 308 | The `POST` is sent again, to the new address | The `DELETE` is sent again | [Source]; [Simulated]: 307 with the npm command, both with npm's HTTP library |
| Redirect 301 or 302 | Followed with a `GET` | The `DELETE` is sent again | [Source], [Simulated] |
| Redirect 303 | Followed with a `GET` | Followed with a `GET` | [Source]; [Simulated] with npm's HTTP library |
| HTTP success with a body that reports a failure | **Success message**, exit code 0 | **Success message**, exit code 0 | [Source], [Simulated] |
| HTTP success with a body that is not JSON | Error, exit code 1 | **Success message**, exit code 0 | [Source], [Simulated] |
| Does the registry finish a request later, after the client gave up? | **[Unverified]** | **[Unverified]** | Section 6 |

## 2. The package

| | |
| --- | --- |
| Version | `npm@11.21.3`, `gitHead` `29d36eeb0dea9b9ad59a246115045effd4872ca0` (as the registry states it; not compared with GitHub) |
| File | `https://registry.npmjs.org/npm/-/npm-11.21.3.tgz` |
| SHA-512 (integrity) | `sha512-5Cf+jE+XctbhH/zjOOqXC+ity7eec/Tkk4Ql38tf6w+1htp2wYPHmE4c1R1Es3DY227Ac14+SLrlYJwkBicbTg==` |
| SHA-256 | `ee5fc68e724c4bdba38db9d96d9c661d4e736e4be7001ae44d2fbbaa52159514` |

**How it was verified:**

1. The SHA-512 value was calculated from the downloaded file with `openssl`. It equals `dist.integrity` in `https://registry.npmjs.org/npm/11.21.3`.
2. Both registry signatures in that metadata are valid for `npm@11.21.3:<calculated integrity>`, with the key `SHA256:DhQ8wR5APBvFHLF/+Tc+AYvPOdTpcIDqOhxsBHRwC7U` from `https://registry.npmjs.org/-/npm/v1/keys`. File, metadata, and keys all come from npm. So this shows that the file is what npm distributes, and not more.
3. The npm that is installed with Node.js 24.23.0 on this computer has the same source files, apart from line endings, spaces at line ends, and a final blank line. The package has five `test` folders of dependencies that the installed copy lacks; the installed copy has a `tap-snapshots` folder and an `.npmrc` that the package lacks.

**The files read.** The line numbers below are those of the package. SHA-256 values:

| File | Version | SHA-256 |
| --- | --- | --- |
| `lib/commands/stage/approve.js` | npm 11.21.3 | `d7b7a893b7aa5ce5dc3fb2c2267bbc5bece2f7912ec1af93b3dd01f74ef542ef` |
| `lib/commands/stage/reject.js` | npm 11.21.3 | `d9f597e36b0305f2b26c9c44c3bf6341b169b5c9d2388076b7cff4791b148fe9` |
| `lib/utils/auth.js` | npm 11.21.3 | `7431af52342e0b6e6e53a663f3b746073a8a0369b5ef4e58e76ac91eccc2361f` |
| `node_modules/npm-registry-fetch/lib/index.js` | 19.1.1 | `9757d6aa767884be9e566ebfeaca76c94d80bbea854b41a42ce8648feb2fca42` |
| `node_modules/npm-registry-fetch/lib/check-response.js` | 19.1.1 | `3be275e675da6d9e16709ba875216c2218d291704ce174127dc95b2fc996ea52` |
| `node_modules/make-fetch-happen/lib/remote.js` | 15.0.6 | `4902d89e949dae492557b734ddb4609ca283e97f4720d1bfc489b5306891fb0e` |
| `node_modules/make-fetch-happen/lib/fetch.js` | 15.0.6 | `7d57bfd656a6ae2a53738fb3f25365d074d9cb7364794005bc70317ff2bf81e8` |
| `node_modules/minipass-fetch/lib/body.js` | 5.0.2 | `f646f6e3c9d781ba878d03ba89d46dc67a94ca5ffc2f8c4b561948503c80d1d6` |

## 3. What the source says

### 3.1 Approval

**[Source]** `approve.js`, `StageApprove.exec`, lines 24 to 31:

```js
await otplease(this.npm, opts, o =>
  npmFetch.json(`/-/stage/${stageId}/approve`, {
    ...o,
    method: 'POST',
  })
)

output.standard(`Staged package ${stageId} approved and published successfully.`, { [META]: true, redact: false })
```

The return value is not used. So the message depends only on whether an error was thrown.

**No retry after an error.** `make-fetch-happen/lib/remote.js`, `remoteFetch`. Lines 84 to 89 decide after an answer:

```js
// do not retry POST requests, or requests with a streaming body
// do retry requests with a 408, 420, 429 or 500+ status in the response
const isStream = Minipass.isStream(req.body)
const isRetriable = req.method !== 'POST' &&
    !isStream &&
    ([408, 420, 429].includes(res.status) || res.status >= 500)
```

Lines 113 to 115 decide after an exception, such as a lost connection or a timeout:

```js
if (req.method === 'POST' || isRetryError) {
  throw err
}
```

`npm-registry-fetch/lib/index.js` passes the retry settings on (lines 125 to 130), but they have no effect on a `POST`. `fetch-retries` is 2 by default (`@npmcli/config/lib/definitions/definitions.js`, line 765).

### 3.2 Second factor

**[Source]** `lib/utils/auth.js`, `otplease`, lines 6 to 33. It sends the request without a code first. Only if that fails with `EOTP`, or with `E401` and the text "one-time pass", does it ask for the second factor and send the request **once more** with it (line 22 after a web login, line 28 after a typed code). An error of this second request is not caught, so there is no third one. Without a terminal, the first error is final (lines 10 to 12).

So one approval with a second factor is normally two `POST` requests, of which npm refuses the first one. That the registry does nothing with the refused one is an assumption about the registry **[Unverified]**.

### 3.3 Redirects

**[Source]** `make-fetch-happen/lib/fetch.js`. `fetch` (lines 96 to 116) follows a redirect by calling itself with a new request. `getRedirect`, lines 74 to 81, changes the method only in these cases:

```js
if (
  response.status === 303 ||
  (request.method === 'POST' && [301, 302].includes(response.status))
) {
  _opts.method = 'GET'
```

So after 307 and 308 a `POST` stays a `POST`. The limit is 20 redirects (`minipass-fetch/lib/request.js`, line 120; `canFollowRedirect`, line 34). After 301, 302, or 303, the success message of an approval rests on the answer to a `GET` of another address.

Whether npm's registry ever answers an approval with a redirect is **[Unverified]**.

### 3.4 Rejection

**[Source]** `reject.js`, `StageReject.exec`, lines 25 to 33, sends `DELETE /-/stage/<stage id>` with `ignoreBody: true`. The exceptions for `POST` in section 3.1 do not cover `DELETE`. So it is repeated after 408, 420, 429, and 5xx, and after most connection errors: 3 requests in total with the default setting.

An error is therefore no proof that nothing was rejected. The first request may have worked and only its answer may have been lost.

### 3.5 Success answers

**[Source]** `npm-registry-fetch/lib/check-response.js`, `checkResponse`, lines 11 to 40, treats only a status of 400 or more as an error. No code looks for an error inside a successful answer.

- **Approval:** `fetchJSON` (`npm-registry-fetch/lib/index.js`, lines 172 to 175) only parses the body as JSON. Any valid JSON leads to the success message, also `{"ok":false}`, and also with status 202. If the body is not JSON, `json` in `minipass-fetch/lib/body.js` (lines 74 to 84) throws "invalid json response body". npm then reports an error **although the registry answered with success.**
- **Rejection:** the body is thrown away unread (`checkResponse`, lines 34 to 37). Even a body that is not JSON leads to the success message.

## 4. What was simulated

### 4.1 The npm commands against a stand-in

The verified package ran as `npm stage approve` and `npm stage reject` against an HTTP server on `127.0.0.1` that counts requests. The stage id was made up, the configuration files were empty, no credentials were sent, and the HTTPS proxy was set to a closed port, so that nothing could leave the computer. Script: appendix A. Run once on 2026-12-27, in the correction round before this note, and not repeated for it, because the maintainer then excluded running these commands. The output is complete:

```text
approve | 408                         | 1 POST                      | exit 1 | success line: false | E408
approve | 429                         | 1 POST                      | exit 1 | success line: false | E429
approve | 500                         | 1 POST                      | exit 1 | success line: false | E500
approve | 503                         | 1 POST                      | exit 1 | success line: false | E503
approve | 200 JSON                    | 1 POST                      | exit 0 | success line: true |
approve | 200 JSON that says failure  | 1 POST                      | exit 0 | success line: true |
approve | 200 not JSON                | 1 POST                      | exit 1 | success line: false | FETCH_ERROR
approve | 202 JSON                    | 1 POST                      | exit 0 | success line: true |
approve | connection reset            | 1 POST                      | exit 1 | success line: false | ECONNRESET
approve | no answer (client timeout)  | 1 POST                      | exit 1 | success line: false | FETCH_ERROR
approve | 307 once, then 200          | 2 POST,POST                 | exit 0 | success line: true |
approve | 302 once, then 200          | 2 POST,GET                  | exit 0 | success line: true |
approve | OTP asked, then 200         | 2 POST,POST+otp             | exit 0 | success line: true |
approve | OTP asked, then 500         | 2 POST,POST+otp             | exit 1 | success line: false | E500
reject  | 408                         | 3 DELETE,DELETE,DELETE      | exit 1 | success line: false | E408
reject  | 429                         | 3 DELETE,DELETE,DELETE      | exit 1 | success line: false | E429
reject  | 500                         | 3 DELETE,DELETE,DELETE      | exit 1 | success line: false | E500
reject  | 503                         | 3 DELETE,DELETE,DELETE      | exit 1 | success line: false | E503
reject  | 200 JSON                    | 1 DELETE                    | exit 0 | success line: true |
reject  | 200 JSON that says failure  | 1 DELETE                    | exit 0 | success line: true |
reject  | 200 not JSON                | 1 DELETE                    | exit 0 | success line: true |
reject  | 202 JSON                    | 1 DELETE                    | exit 0 | success line: true |
reject  | connection reset            | 3 DELETE,DELETE,DELETE      | exit 1 | success line: false | ECONNRESET
reject  | no answer (client timeout)  | 3 DELETE,DELETE,DELETE      | exit 1 | success line: false | FETCH_ERROR
reject  | 307 once, then 200          | 2 DELETE,DELETE             | exit 0 | success line: true |
reject  | 302 once, then 200          | 2 DELETE,DELETE             | exit 0 | success line: true |
reject  | OTP asked, then 200         | 2 DELETE,DELETE+otp         | exit 0 | success line: true |
reject  | OTP asked, then 500         | 4 DELETE,DELETE+otp,DELETE+otp,DELETE+otp| exit 1 | success line: false | E500
```

What differed from normal use: the waiting times between retries and the client timeout were shortened, but not the number of retries. For the two cases with a second factor, the process was told that it runs in a terminal, and a made-up code was typed.

### 4.2 npm's HTTP library

To cover all five redirects, the bundled `npm-registry-fetch` was called directly, with the neutral path `/neutral` and without any npm command. Script: appendix B. Output:

```text
301 POST -> POST,GET | ok 200
301 DELETE -> DELETE,DELETE | ok 200
302 POST -> POST,GET | ok 200
302 DELETE -> DELETE,DELETE | ok 200
303 POST -> POST,GET | ok 200
303 DELETE -> DELETE,GET | ok 200
307 POST -> POST,POST | ok 200
307 DELETE -> DELETE,DELETE | ok 200
308 POST -> POST,POST | ok 200
308 DELETE -> DELETE,DELETE | ok 200
endless 308: POST sent 21 times, then EMAXREDIRECT
```

The last line means that a `POST` is sent up to 21 times if every answer is a 308.

## 5. What the simulation shows, and what it does not

It shows, for this version and these answers, how many requests the client sends, with which method, and which message and exit code follow. It agrees with the source in every case.

It does not show:

- how npm's registry answers an approval or a rejection, or that it ever gives one of these answers;
- the web login for the second factor;
- behavior behind an HTTP proxy, or with a reused connection that the server has already closed;
- another version of npm. A new version needs a new look at sections 3 and 4.

## 6. What cannot be established about the registry

All of this is **[Unverified]**. The client's source cannot answer it, a stand-in cannot either, and npm's documentation in the package (`docs/content/commands/npm-stage.md`) says nothing about it:

- whether the registry finishes an approval after the client has lost the connection or timed out;
- whether it, or a proxy or a queue in front of it, delays or repeats a request;
- how long after a request an approval can still take effect;
- what a second approval of the same stage id does, or a rejection while an approval is under way;
- whether a staging that is still listed has an approval under way;
- whether a rejection that was answered with success is final;
- whether a late publication changes a dist-tag that points to a newer version by then.

**So it is wrong to conclude from this note that a failed approval did not happen.** "The client does not repeat it" is not "the registry does not complete it".

## 7. What it means for the runbook

Nothing here changes a rule of `RELEASING.md`; it supports these:

- An approval that ended without an answer, or with an error that is no clear refusal by npm, is `UNKNOWN`. That includes an error about invalid JSON.
- The success message of an approval is npm's answer to the request, and no proof of a publication. `verify-published.ts` is.
- Neither the success message nor an error of `npm stage reject` proves the final state of a staging.
- The command is started once, by hand, and never in a loop.

## Appendix A: the simulation of the npm commands

**It runs `npm stage` commands. Never change the registry address to a real one.** `tty.cjs` pretends to be a terminal, and `empty-user.npmrc` and `empty-global.npmrc` are empty files in the same folder. Usage: `node sim.mjs <package>/bin/npm-cli.js <folder of these files>`.

```js
// tty.cjs
// Pretend to be a terminal, so that npm takes its one-time-password path.
Object.defineProperty(process.stdin,'isTTY',{value:true});Object.defineProperty(process.stdout,'isTTY',{value:true});
```

```js
// sim.mjs
import http from 'node:http'; import {spawn} from 'node:child_process';
const [cli,dir]=process.argv.slice(2); const ID='11111111-1111-4111-8111-111111111111';
const json=(r,s,b,h={})=>{r.writeHead(s,{'content-type':'application/json',...h});r.end(typeof b==='string'?b:JSON.stringify(b))};
const S={
 '200 JSON':(q,r)=>json(r,200,{}),
 '200 JSON that says failure':(q,r)=>json(r,200,{ok:false,status:'failed'}),
 '200 not JSON':(q,r)=>json(r,200,'<html>'),
 '202 JSON':(q,r)=>json(r,202,{status:'pending'}),
 '408':(q,r)=>json(r,408,{error:'x'}),'429':(q,r)=>json(r,429,{error:'x'}),
 '500':(q,r)=>json(r,500,{error:'x'}),'503':(q,r)=>json(r,503,{error:'x'}),
 'connection reset':(q)=>q.socket.destroy(),
 'no answer (client timeout)':()=>{},
 '307 once, then 200':(q,r,n)=>n===1?json(r,307,'{}',{location:q.url+'?again'}):json(r,200,{}),
 '302 once, then 200':(q,r,n)=>n===1?json(r,302,'{}',{location:q.url+'?again'}):json(r,200,{}),
 'OTP asked, then 200':(q,r)=>q.headers['npm-otp']?json(r,200,{}):json(r,401,{error:'otp'},{'www-authenticate':'OTP'}),
 'OTP asked, then 500':(q,r)=>q.headers['npm-otp']?json(r,500,{error:'x'}):json(r,401,{error:'otp'},{'www-authenticate':'OTP'}),
};
for(const cmd of ['approve','reject']) for(const [name,h] of Object.entries(S)){
 const seen=[]; const srv=http.createServer((q,r)=>{seen.push(q.method+(q.headers['npm-otp']?'+otp':'')+(q.headers.authorization?'+AUTH':''));h(q,r,seen.length)});
 await new Promise(k=>srv.listen(0,'127.0.0.1',k));
 const args=[...(name.startsWith('OTP')?['--require',dir+'/tty.cjs']:[]),cli,'stage',cmd,ID,`--registry=http://127.0.0.1:${srv.address().port}/`,`--userconfig=${dir}/empty-user.npmrc`,`--globalconfig=${dir}/empty-global.npmrc`,`--cache=${dir}/cache`,'--update-notifier=false','--https-proxy=http://127.0.0.1:9','--noproxy=127.0.0.1','--fetch-retry-mintimeout=50','--fetch-retry-maxtimeout=100','--fetch-timeout=1500'];
 const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>!/^npm_|TOKEN|proxy/i.test(k)));
 const p=spawn(process.execPath,args,{cwd:dir,env}); let o='';p.stdout.on('data',d=>o+=d);p.stderr.on('data',d=>o+=d);
 p.stdin.on('error',()=>{}); if(name.startsWith('OTP'))setTimeout(()=>p.stdin.write('123456\n'),1500); else p.stdin.end();
 const kill=setTimeout(()=>p.kill(),40000); const code=await new Promise(k=>p.on('exit',k)); clearTimeout(kill);
 srv.closeAllConnections();srv.close();
 const success=/approved and published successfully|has been rejected/.test(o);
 const e=(o.match(/npm error (?:code )?(\S.*)/)||[])[1]||'';
 console.log(`${cmd.padEnd(8)}| ${name.padEnd(28)}| ${String(seen.length)} ${seen.join(',').padEnd(26)}| exit ${code} | success line: ${success} | ${e}`);
}
```

## Appendix B: the redirects with npm's HTTP library

It runs no npm command. Usage: `node redirect.cjs <package>`.

```js
// npm 11.21.3's bundled npm-registry-fetch, called directly. No npm command, neutral path, loopback only.
const http = require('node:http'); const root = process.argv[2];
const rf = require(root + '/node_modules/npm-registry-fetch');
(async () => {
  for (const status of [301, 302, 303, 307, 308]) for (const method of ['POST', 'DELETE']) {
    const seen = []; const srv = http.createServer((q, r) => { seen.push(q.method); if (seen.length === 1) { r.writeHead(status, { location: '/moved' }); r.end('{}'); } else { r.writeHead(200, { 'content-type': 'application/json' }); r.end('{}'); } });
    await new Promise((k) => srv.listen(0, '127.0.0.1', k));
    let res; try { res = 'ok ' + (await rf('/neutral', { registry: `http://127.0.0.1:${srv.address().port}/`, method, fetchRetries: 2, fetchRetryMintimeout: 20, fetchRetryMaxtimeout: 40, cache: undefined })).status; } catch (e) { res = 'error ' + e.code; }
    console.log(status, method, '->', seen.join(','), '|', res); srv.closeAllConnections(); srv.close();
  }
  // Every answer is a redirect: how many times is the POST sent?
  let n = 0; const loop = http.createServer((q, r) => { n++; r.writeHead(308, { location: '/again' + n }); r.end(); });
  await new Promise((k) => loop.listen(0, '127.0.0.1', k));
  try { await rf('/neutral', { registry: `http://127.0.0.1:${loop.address().port}/`, method: 'POST' }); } catch (e) { console.log('endless 308: POST sent', n, 'times, then', e.code); } loop.closeAllConnections(); loop.close();
})();
```
