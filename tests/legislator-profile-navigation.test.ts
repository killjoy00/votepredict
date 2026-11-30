import test from 'node:test';
import assert from 'node:assert/strict';
import {legislatorProfileLinks} from '../src/legislators/profile-navigation.js';
test('profile exposes every research destination with a unique key',()=>{
  const id='a-b',path='/dashboard/legislators/'+id;
  const items=legislatorProfileLinks(id);
  assert.equal(items.length,6);
  assert.equal(new Set(items.map(x=>x.key)).size,6);
  assert.deepEqual(items.map(x=>x.href),[path+'/votes',path+'/committee-votes',path+'/activity',path+'/evidence','/dashboard/legislators/compare?left='+id,path+'/forecast-accuracy']);
  assert.equal(legislatorProfileLinks('a/b')[0].href,'/dashboard/legislators/a%2Fb/votes');
});
