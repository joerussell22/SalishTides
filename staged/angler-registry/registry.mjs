// Review-only. The public site has no database, session or mail binding.
import {createBudget} from './cost.mjs';
import {createHandler} from './guard.mjs';
import {deliverNotice, verifiedAddress} from './notify.mjs';

const denied = {error: 'not_allowed'};
const dayInWashington = new Intl.DateTimeFormat('sv-SE', {
  timeZone:'America/Los_Angeles', year:'numeric', month:'2-digit', day:'2-digit'
});
const areas = new Set(['sound','green','washington','chelan','coast','columbia']);
const roles = new Set(['owner','guest','bank']);
const uuid = id => typeof id === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(id);
const validDay = (day,today) => {
  if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const stamp=Date.parse(day+'T12:00:00Z');
  return Number.isFinite(stamp) && new Date(stamp).toISOString().slice(0,10)===day &&
    day>=today && stamp-Date.parse(today+'T12:00:00Z') <= 30*86400000;
};
const matches = (cmd, ...fields) => Object.keys(cmd).length===1+fields.length &&
  fields.every(k=>Object.hasOwn(cmd,k));
const allowed = (a,b) => `NOT EXISTS (SELECT 1 FROM blocks b
  WHERE (b.blocker=${a} AND b.blocked=${b}) OR (b.blocker=${b} AND b.blocked=${a}))`;

function queries(db) {
  // Do not read privacy-sensitive state from a possibly stale replica.
  const session=db.withSession('first-primary');
  const stmt=(sql,...args)=>session.prepare(sql).bind(...args);
  const first=(sql,...args)=>stmt(sql,...args).first();
  const all=async(sql,...args)=>(await stmt(sql,...args).all()).results;
  const changed=async (...args)=>(await first(...args)) ? {ok:true} : denied;
  return {first,all,changed,stmt,batch:statements=>session.batch(statements)};
}
const participant = 'id=? AND (owner=? OR guest=?) AND day>=?';
const membership = 'EXISTS(SELECT 1 FROM members WHERE subject=? AND enabled=1)';
const accepted = 'SELECT * FROM current_intros WHERE '+participant+" AND status='accepted'";
const contact = async (resolve, id) => {
  const u=await resolve(id);
  // An opaque provider version, rotated on address change, never the address.
  if (u?.id!==id || !verifiedAddress(u) || typeof u.contactVersion!=='string' ||
      !/^[A-Za-z0-9_-]{1,128}$/.test(u.contactVersion)) return null;
  return u;
};

export function createRegistry({db,auth,admit,limit,origin,resolve,reauth,allowAction,
                                clock=Date.now,allowMail,send}={}) {
  const today=()=>dayInWashington.format(clock());
  const run=async (actor,c)=>{
    const q=queries(db), day=today();
    const {action,id}=c;
    if (typeof action!=='string' || !Object.hasOwn(c,'action') ||
        await allowAction(actor,action)!==true) return denied;

    if (action==='profile' && matches(c,'alias','notify')) {
      if (typeof c.alias!=='string' || !/^[a-zA-Z][a-zA-Z0-9_-]{2,23}$/.test(c.alias) ||
          /[0-9]{7}/.test(c.alias) || typeof c.notify!=='boolean') return denied;
      // Keep the handle stable across open consents.
      return q.changed(`INSERT INTO members(subject,alias,notify) VALUES(?,?,?)
        ON CONFLICT(subject) DO UPDATE SET notify=excluded.notify
        WHERE members.enabled=1 AND members.alias=excluded.alias COLLATE BINARY RETURNING 1`,
        actor,c.alias,+c.notify);
    }
    const profile=await q.first('SELECT alias,notify FROM members WHERE subject=? AND enabled=1',actor);
    if (action==='me' && matches(c)) {
      if (!profile) return {profile:null,mine:[],requests:[]};
      const mine=await q.all('SELECT id,area,role,day FROM plans WHERE owner=? AND day>=?',actor,day);
      const rows=await q.all(`SELECT id,area,role,day,status,familiarity,gear,owner=? AS incoming,
        CASE WHEN owner=? THEN guest_alias ELSE owner_alias END AS alias,
        (CASE WHEN owner=? THEN owner_grant ELSE guest_grant END) IS NOT NULL AS shared,
        (owner_grant IS NOT NULL AND guest_grant IS NOT NULL) AS mutual
        FROM current_intros WHERE (guest=? OR owner=?) AND day>=? ORDER BY day,id`,actor,actor,actor,actor,actor,day);
      return {profile:{alias:profile.alias,notify:!!profile.notify},mine,
        requests:rows.map(r=>({...r,incoming:!!r.incoming,shared:!!r.shared,mutual:!!r.mutual}))};
    }
    if (!profile) return denied;
    if (action==='notifyOff' && matches(c))
      return q.changed('UPDATE members SET notify=0 WHERE subject=? AND enabled=1 RETURNING 1',actor);
    if (action==='delete' && matches(c))
      return q.changed('DELETE FROM members WHERE subject=? RETURNING 1',actor);

    if (action==='post' || action==='search') {
      const {area,role,day:date,replaceId}=c;
      if (!areas.has(area) || !roles.has(role) || !validDay(date,day)) return denied;
      if (action==='post') {
        if (!matches(c,'area','role','day','replaceId') ||
            (replaceId!==null && !uuid(replaceId))) return denied;
        return q.changed(`INSERT INTO plans(id,owner,area,role,day)
          SELECT ?,?,?,?,? WHERE ${membership} AND
            (? IS NULL OR EXISTS(SELECT 1 FROM plans WHERE owner=? AND id=?))
          ON CONFLICT(owner) DO UPDATE SET id=excluded.id,area=excluded.area,
            role=excluded.role,day=excluded.day
          WHERE plans.id=? OR (plans.day<? AND ? IS NULL) RETURNING 1`,
          crypto.randomUUID(),actor,area,role,date,actor,replaceId,actor,replaceId,replaceId,day,replaceId);
      }
      if (!matches(c,'area','role','day')) return denied;
      const items=await q.all(`SELECT p.id,m.alias,p.area,p.role,p.day FROM plans p
        JOIN members m ON m.subject=p.owner AND m.enabled=1
        JOIN members viewer ON viewer.subject=? AND viewer.enabled=1
        WHERE p.area=? AND p.role=? AND p.day=? AND p.owner<>viewer.subject
          AND ${allowed('p.owner','viewer.subject')}
          AND NOT EXISTS(SELECT 1 FROM introductions i WHERE i.plan=p.id
            AND (i.status='accepted' OR i.guest=viewer.subject))
          ORDER BY p.id LIMIT 25`,actor,area,role,date);
      return {items};
    }
    if (!uuid(id) || !(matches(c,'id') || (action==='request' && matches(c,'id','familiarity','gear')))) return denied;
    if (action==='close')
      return q.changed('DELETE FROM plans WHERE id=? AND owner=? RETURNING 1',id,actor);

    // Enqueue in the same transaction as the state change. A suppressed notice
    // never prevents inbox access. No address, nickname or message in the queue.
    async function transition(statement,intro,kind,recipient) {
      const state=kind==='request'?"status='pending'":kind==='accepted'?"status='accepted'":
        "status='accepted' AND owner_grant IS NOT NULL AND guest_grant IS NOT NULL";
      const rows=await q.batch([statement,q.stmt(`INSERT OR IGNORE INTO notices(id,intro,recipient,kind,created)
        SELECT ?,i.id,m.subject,?,? FROM current_intros i JOIN members m ON m.subject=${recipient}
        WHERE changes()=1 AND i.id=? AND m.notify=1 AND ${state}`,
        crypto.randomUUID(),kind,clock(),intro)]);
      return rows[0].results?.length===1?{ok:true}:denied;
    }
    if (action==='request') {
      const {familiarity=null,gear=null}=c;
      if (![null,'new','familiar'].includes(familiarity) || ![null,'bringing','need'].includes(gear)) return denied;
      const intro=crypto.randomUUID();
      return transition(q.stmt(`INSERT OR IGNORE INTO introductions(id,plan,guest,familiarity,gear)
        SELECT ?,p.id,g.subject,?,? FROM plans p JOIN members h ON p.owner=h.subject AND h.enabled=1
        JOIN members g ON g.subject=? AND g.enabled=1
        WHERE p.id=? AND p.day>=? AND p.owner<>g.subject AND ${allowed('p.owner','g.subject')}
          AND NOT EXISTS(SELECT 1 FROM introductions WHERE plan=p.id AND status='accepted')
          AND (SELECT count(*) FROM introductions WHERE guest=g.subject AND status='pending')<25
          AND (SELECT count(*) FROM introductions WHERE plan=p.id)<25 RETURNING 1`,
        intro,familiarity,gear,actor,id,day),intro,'request','i.owner');
    }
    const identity=[id,actor,actor,day];
    if (action==='accept') {
      return transition(q.stmt(`UPDATE introductions SET status='accepted'
        WHERE status='pending' AND id IN (SELECT id FROM current_intros
        WHERE id=? AND owner=? AND day>=?) RETURNING 1`,id,actor,day),id,'accepted','i.guest');
    }
    if (action==='withdraw')
      return q.changed(`DELETE FROM introductions WHERE id IN
        (SELECT id FROM current_intros WHERE ${participant}) RETURNING 1`,...identity);
    if (action==='block')
      return q.changed(`INSERT INTO blocks(blocker,blocked) SELECT ?,
        CASE WHEN guest=? THEN owner ELSE guest END FROM current_intros
        WHERE ${participant} RETURNING 1`,actor,actor,...identity);
    if (action==='revoke')
      return q.changed(`UPDATE introductions SET owner_grant=NULL,guest_grant=NULL
        WHERE id IN (SELECT id FROM current_intros WHERE ${participant} AND status='accepted') RETURNING 1`,...identity);
    if (action!=='share' && action!=='reveal') return denied;
    const pair=await q.first(accepted,...identity);
    if (!pair) return denied;
    const isOwner=actor===pair.owner;
    const other=isOwner?pair.guest:pair.owner;
    if (await admit(other)!==true) return denied;
    if (action==='share') {
      const user=await contact(resolve,actor);
      if (!user) return denied;
      const column=isOwner?'owner_grant':'guest_grant';
      return transition(q.stmt(`UPDATE introductions SET ${column}=?
        WHERE ${column} IS NULL AND id IN
        (SELECT id FROM current_intros WHERE ${participant} AND status='accepted') RETURNING 1`,
        user.contactVersion,id,actor,actor,today()),id,'contact',isOwner?'i.guest':'i.owner');
    }
    if (!pair.owner_grant || !pair.guest_grant) return denied;
    const [owner,guest]=await Promise.all([contact(resolve,pair.owner),contact(resolve,pair.guest)]);
    if (!owner || !guest) return denied;
    // Check both current versions and both live grants AFTER identity lookup.
    const live=await queries(db).first(accepted+' AND owner_grant=? AND guest_grant=?',
      id,actor,actor,today(),owner.contactVersion,guest.contactVersion);
    return live?{email:isOwner?guest.email:owner.email}:denied;
  };

  // A trusted, private mail consumer may call dispatch. No public drain route.
  async function dispatch(eventId) {
    if (!uuid(eventId) || typeof send!=='function' || typeof allowMail!=='function') return false;
    try {
      const q=queries(db);
      const pending=await q.first(`SELECT n.recipient,i.owner,i.guest FROM notices n
        JOIN current_intros i ON n.intro=i.id WHERE n.id=?`,eventId);
      if (!pending || await admit(pending.owner)!==true || await admit(pending.guest)!==true ||
          await allowMail(eventId)!==true) return false;
      const claim=id=>queries(db).first(`DELETE FROM notices WHERE id=? AND created>?
        AND recipient IN (SELECT subject FROM members WHERE notify=1 AND enabled=1)
        AND intro IN (SELECT id FROM current_intros WHERE day>=?)
        RETURNING recipient AS recipientId,kind`,id,clock()-86400000,today());
      return deliverNotice({eventId,origin,claim,resolve:async uid=>{
        const user=await resolve(uid);
        return user?.id===uid?user:null;
      },send});
    } catch { return false; }
  }
  async function purge() {
    const q=queries(db);
    return q.batch([
      q.stmt('DELETE FROM notices WHERE created<=?',clock()-86400000),
      q.stmt('DELETE FROM plans WHERE day<?',today())
    ]);
  }
  const handle=createHandler({origin,auth,admit,limit,reauth,execute:run});
  return {handle,dispatch,purge};
}

// Composition root. No outbound mail transport or paid service by default.
// Provide private bindings only from server configuration, never request JSON.
export function assembleRegistry({db,auth,admit,limit,origin,resolve,reauth,send,actionsPerDay,noticesPerDay}={}) {
  return createRegistry({db,auth,admit,limit,origin,resolve,reauth,send,
    ...createBudget({db,actionsPerDay,noticesPerDay})});
}
