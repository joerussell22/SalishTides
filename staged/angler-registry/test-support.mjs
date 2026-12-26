// Test-only SQL adapter. No network, credentials, live fixtures, or persistence.
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {createRegistry} from './registry.mjs';
export const origin='https://salishvibes.com';

export function makeDb(){
  const sql=new DatabaseSync(':memory:', {enableForeignKeyConstraints:true});
  sql.exec(readFileSync(new URL('./schema.sql',import.meta.url),'utf8'));
  const db={
    withSession(key){
      if (key!=='first-primary') throw Error('expected primary');
      return this;
    },
    prepare(text) {
      const prepared=sql.prepare(text);
      return {bind(...args){
        const all=()=>({results:prepared.all(...args)});
        return {all,first:()=>all().results[0]??null};
      }};
    },
    batch(stmts){
      sql.exec('BEGIN IMMEDIATE');
      try {
        const results=stmts.map(q=>q.all());
        sql.exec('COMMIT');
        return results;
      } catch(error) {
        sql.exec('ROLLBACK');
        throw error;
      }
    }
  };
  return {db,sql};
}

export function harness(options={}){
  const {db,sql}=makeDb();
  const now={value:Date.parse('2026-12-26T16:00:00Z')};
  const users=new Map(['A','B','C','D'].map(id=>[id,{
    id, email:id+'@example.test', emailVerified:true,contactVersion:'v1',eligible:true
  }]));
  const sent=[];
  const auth={api:{async getSession({headers}){
    const id=headers.get('cookie')?.split('=')[1];
    if (!users.has(id)) return null;
    return {user:users.get(id),session:{id:"session_"+id,userId:id,expiresAt:new Date(Date.now()+60000)}};
  }}};
  const args={db,auth,origin,reauth:async(id,sid)=>sid==="session_"+id,limit:async()=>true,admit:async id=>users.get(id)?.eligible===true,
    allowAction:async()=>true,clock:()=>now.value,resolve:async id=>users.get(id),
    allowMail:async()=>true,send:async msg=>{sent.push(msg);return true},...options};
  const {handle,dispatch,purge}=createRegistry(args);
  async function raw(id,cmd){
    const req=new Request(origin+'/api/angler',{method:'POST',headers:{
      cookie:'test='+id,origin,'content-type':'application/json','x-salish-request':'1'
    },body:JSON.stringify(cmd)});
    return handle(req);
  }
  const call=async(id,action,fields={})=>{
    const resp=await raw(id,{action,...fields});
    if(resp.status===503) throw Error('Unexpected unavailable: '+action);
    return resp.json();
  };
  return {sql,db,call,raw,users,sent,now,handle,dispatch,purge,args};
}
