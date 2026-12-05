/** A blocked deletion is a notification, not a failed request.
 * Wait for closing connections; only report success after the success event.
 * A timed-out IDB request cannot be cancelled and may finish later.
 */
export function deleteTestDatabase(name,timeoutMs=15000){
 if(!/^continuum-core-v1-studio-test-[0-9a-f-]{36}$/.test(name))return Promise.reject(Error('refusing to delete non-test database'));
 return new Promise((resolve,reject)=>{
  const request=indexedDB.deleteDatabase(name);let blockedEvents=0,settled=false;
  const timer=setTimeout(()=>finish(Error('test database deletion still pending after '+timeoutMs+' ms; blocked events '+blockedEvents)),timeoutMs);
  function finish(error){if(settled)return;settled=true;clearTimeout(timer);if(error)reject(error);else resolve({blockedEvents})}
  request.onblocked=()=>{blockedEvents++};
  request.onsuccess=()=>finish();
  request.onerror=()=>finish(request.error??Error('test database deletion failed'));
 });
}
