'use strict'
const assert = require('node:assert/strict')
const { test } = require('node:test')
const http = require('node:http')
const { createHmac } = require('node:crypto')
const { spawnSync } = require('node:child_process')
const { HOST, PATH, handler } = require('../stripe-ingress.cjs')
function bind(s) { return new Promise((ok, no) => { s.once('error', no); s.listen(0, '127.0.0.1', () => ok(s.address().port)) }) }
function close(s) { return new Promise(ok => s.close(ok)) }
function send(port, path, method, body, options={}) {
  return new Promise((ok,no) => {
    const req=http.request({host:'127.0.0.1',port,path,method,headers:{host:HOST,'content-type':'application/json',
      'stripe-signature':'synthetic-test-only','content-length':Buffer.byteLength(body),...options}},res=>{
      const chunks=[];res.on('data',c=>chunks.push(c));res.on('end',()=>ok({status:res.statusCode,body:Buffer.concat(chunks).toString()}))
    });req.on('error',no);req.end(body)
  })
}
test('only the exact synthetic POST is forwarded with byte-identical body and signature',async()=>{
  const received=[]
  const upstream=http.createServer((req,res)=>{
    const buffers=[];req.on('data',b=>buffers.push(b));req.on('end',()=>{
      received.push({path:req.url,method:req.method,body:Buffer.concat(buffers),signature:req.headers['stripe-signature'],authorization:req.headers.authorization})
      res.end('internal response not echoed')
    })
  })
  const port=await bind(upstream)
  const ingress=http.createServer(handler({upstreamHost:'127.0.0.1',upstreamPort:port}))
  const ip=await bind(ingress)
  try{
    assert.equal((await send(ip,'/app','GET','')).status,404)
    assert.equal((await send(ip,PATH,'GET','')).status,405)
    assert.equal((await send(ip,PATH,'POST','{}',{host:'another.example.invalid'})).status,404)
    assert.equal((await send(ip,PATH,'POST','{}',{'stripe-signature':''})).status,400)
    assert.equal((await send(ip,PATH,'POST','{}',{'content-type':'text/plain'})).status,400)
    assert.equal(received.length,0)
    const body=Buffer.from(' { "id": "event_synthetic", "description": "White PLA" }\n')
    assert.deepEqual(await send(ip,PATH,'POST',body,{authorization:'ignored-local-fixture'}),{status:200,body:''})
    assert.deepEqual(received,[{path:PATH,method:'POST',body,signature:'synthetic-test-only',authorization:undefined}])
  }finally{await close(ingress);await close(upstream)}
})

test('guarded Raw mode rejects invalid or live input before the provider and preserves bytes for native verification',async()=>{
  const secret = 'not-a-real-stripe-secret--local-hmac-fixture-only'
  const stamp = 1797498000
  const now = () => stamp * 1000
  function signature(body, time = stamp) {
    return "t=" + time + ",v1=" + createHmac('sha256',secret).update(time + '.').update(body).digest('hex')
  }
  const received = []
  let backendStatus = 200
  const upstream = http.createServer((req,res)=>{
    const chunks=[]
    req.on('data',c=>chunks.push(c))
    req.on('end',()=> {
      received.push({body:Buffer.concat(chunks),signature:req.headers['stripe-signature']})
      res.writeHead(backendStatus)
      res.end('private response omitted')
    })
  })
  const port=await bind(upstream)
  const ingress=http.createServer(handler({upstreamHost:'127.0.0.1',upstreamPort:port,sandboxSecret:secret,now}))
  const ip=await bind(ingress)
  const fixture = Buffer.from(' { "id": "synthetic_test_event", "livemode": false, "description": "A$24 – 白色" }\n')
  const liveFlag = Buffer.from('{"livemode":true,"id":"synthetic_live_flag"}')
  const unknown = Buffer.from('{"unknown":false}')
  const invalidJson = Buffer.from('not JSON')
  const matching = signature(fixture)
  try {
    for (const [p,m,out] of [
      [PATH + '?not=exact','POST',404], [PATH + '/','POST',404], [PATH.toUpperCase(),'POST',404],
      ['/admin','POST',404], [PATH,'GET',405], [PATH,'HEAD',405], [PATH,'PUT',405]
    ]) assert.equal((await send(ip,p,m,fixture,{'stripe-signature':matching})).status,out)
    for (const [body,header] of [
      [fixture,''], [fixture,'nonsense'], [fixture,"t="+stamp+",v1="+('0'.repeat(64))],
      [fixture,signature(fixture,stamp-301)], [fixture,signature(fixture,stamp+301)],
      [fixture,matching+",t="+stamp], [Buffer.concat([fixture,Buffer.from(' ')]),matching],
      [liveFlag,signature(liveFlag)], [unknown,signature(unknown)], [invalidJson,signature(invalidJson)]
    ]) assert.deepEqual(await send(ip,PATH,'POST',body,{'stripe-signature':header}),{status:400,body:''})
    assert.equal(received.length,0)

    const multiSignature=matching + ",v1=" + ("0".repeat(64))
    assert.deepEqual(await send(ip,PATH,'POST',fixture,{'stripe-signature':multiSignature}),{status:200,body:''})
    assert.deepEqual(received,[{body:fixture,signature:multiSignature}])

    backendStatus=400
    assert.deepEqual(await send(ip,PATH,'POST',fixture,{'stripe-signature':matching}),{status:502,body:''})
    assert.equal(received[1].signature,matching)
  } finally { await close(ingress); await close(upstream) }
})

test('invalid Raw gateway invocation fails closed before serving',()=>{
  const response=spawnSync(process.execPath,[require.resolve('../stripe-ingress.cjs'),'--verify-sandbox-signature','extra'],{encoding:'utf8',timeout:3000})
  assert.equal(response.status,1)
  assert.equal(response.stdout,'')
  assert.equal(response.stderr,'Sandbox webhook signing file or mode is not valid\n')
})
