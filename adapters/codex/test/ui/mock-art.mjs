// Loaded only in the isolated art-brief test child process, never the shared server bundle.
import assert from 'node:assert/strict'
globalThis.fetch=async(url,options)=>{
 assert.equal(url,'https://example.invalid/v1/images/edits')
 assert.equal(options.headers.Authorization,'Bearer test-placeholder')
 assert.equal(options.body.getAll('image[]').length,2)
 assert.equal(options.body.get('model'),'example-model')
 const file=options.body.getAll('image[]')[1]
 return Response.json({data:[{b64_json:Buffer.from(await file.arrayBuffer()).toString('base64')}]})
}
