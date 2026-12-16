import test from 'node:test'
import assert from 'node:assert/strict'
import {actions,filterMembers,validConfig} from '../app/model.ts'
const member=(kind,status='active')=>({user_id:kind,display_name:kind,status,roles:[{kind,name:kind}]})
test('authority follows built-in kind, never display label',()=>{
 const fake=member('custom')
 fake.roles[0].name='owner'
 assert.deepEqual(actions(fake,member('guest')),[])
 assert.deepEqual(actions(member('admin'),member('owner','suspended')),[])
 assert.deepEqual(actions(member('owner'),member('admin','suspended')),['active','revoked'])
 assert.deepEqual(actions(member('owner'),member('admin','revoked')),[])
})
test('directory filters intersect',()=>{
 const list=[member('coach'),member('parent')]
 assert.deepEqual(filterMembers(list,' CO ','coach'),[list[0]])
 assert.deepEqual(filterMembers(list,' CO ','parent'),[])
})
test('reject wrong project and elevated keys',()=>{
 assert.equal(validConfig('https://other.supabase.co','sb_publishable_example'),false)
 assert.equal(validConfig('https://nfghvsuawjftwgnhngox.supabase.co','sb_secret_example'),false)
 assert.equal(validConfig('http://127.0.0.1:54321','sb_publishable_test'),true)
})
