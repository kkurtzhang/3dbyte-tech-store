'use strict'
const assert = require('node:assert/strict')
const { test } = require('node:test')
const http = require('node:http')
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
