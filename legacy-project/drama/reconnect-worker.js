// Only handle the drama document during an outage. Never cache API data or media.
self.addEventListener('install',event=>event.waitUntil(self.skipWaiting()))
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()))
self.addEventListener('fetch',event=>{
 const r=event.request,u=new URL(r.url)
 if(r.mode!=='navigate'||r.method!=='GET'||u.origin!==self.location.origin||u.pathname!=='/api/drama/')return
 event.respondWith((async()=>{
   try{
     const page=await fetch(r)
     if(![401,502,503,504].includes(page.status))return page
   }catch{}
   return new Response(RECOVERY_HTML,{headers:{'Content-Type':'text/html;charset=utf-8','Cache-Control':'no-store'}})
 })())
})
