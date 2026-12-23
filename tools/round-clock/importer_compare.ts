const [ver,fn,mode]=Deno.args;const HOST="abcdefghijklmnopqrst.supabase.co";
for(const [k,v] of Object.entries({SUPABASE_URL:"https://"+HOST,SUPABASE_SERVICE_ROLE_KEY:"svc",SQUARE_PRODUCTION_ACCESS_TOKEN:"sq",SQUARE_PEPPER_JUNCTION_LOCATION_ID:"LOC"}))Deno.env.set(k,v);
const log:any[]=[],clock:any[]=[],sq:string[]=[];const m=(a:number)=>({amount:a,currency:"USD"});
const ord=(id:string,o:any={})=>({id,location_id:"LOC",state:"COMPLETED",customer_id:"SQC",created_at:"2025-06-01T10:00:00Z",updated_at:"2025-06-20T10:00:00Z",closed_at:"2025-06-20T10:00:00Z",total_money:m(1499),tenders:[{payment_id:"P-"+id,customer_id:"SQC"}],source:{name:"Src "+id},fulfillments:[{type:"SHIPMENT",shipment_details:{recipient:{address:{administrative_district_level_1:"AZ",country:"US"}}}}],line_items:[{uid:"L1",catalog_object_id:"DTETOQNQWWGLM67S7OYO5CZH",quantity:"1",name:"Bamm",total_money:m(1499),base_price_money:m(1499)}],...o});
const pay=(id:string,p:any={})=>({id:"P-"+id,order_id:id,status:"COMPLETED",customer_id:"SQC",location_id:"LOC",created_at:"2025-06-01T10:02:00Z",updated_at:"2025-06-01T10:03:00Z",total_money:m(1499),amount_money:m(1499),application_details:{square_product:"ONLINE_STORE"},billing_address:{postal_code:"02812",country:"US"},...p});
const orders:any={A:ord("A"),TENDERONLY:ord("TENDERONLY"),BARE:ord("BARE",{source:undefined}),CASH:ord("CASH",{tenders:[]}),SPLIT:ord("SPLIT",{tenders:[{payment_id:"P2-SPLIT",customer_id:"SQC"},{payment_id:"P-SPLIT",customer_id:"SQC"}]}),PAYDOWN:ord("PAYDOWN"),OPEN:ord("OPEN",{state:"OPEN",closed_at:undefined})};
const pays:any={"P-A":pay("A"),"P-TENDERONLY":pay("TENDERONLY",{customer_id:undefined}),"P-BARE":pay("BARE",{application_details:undefined,billing_address:undefined}),"P-SPLIT":pay("SPLIT",{created_at:"2025-06-01T09:00:00Z",total_money:m(700),amount_money:m(700)}),"P2-SPLIT":pay("SPLIT",{id:"P2-SPLIT",created_at:"2025-06-01T09:30:00Z",total_money:m(799),amount_money:m(799)}),"P-OPEN":pay("OPEN")};
const J=(b:any,s=200)=>new Response(b===null?"null":JSON.stringify(b),{status:s,headers:{"content-type":"application/json"}});
const scrub=(x:any):any=>JSON.parse(JSON.stringify(x,(k,v)=>/^(completed_at|started_at)$/.test(k)&&typeof v==="string"&&Date.now()-Date.parse(v)<60000?"NOW":v));
globalThis.fetch=(async(i:any,init:any={})=>{const r=new Request(i,init),u=new URL(r.url),body=r.method==="GET"?null:JSON.parse((await r.text())||"null");
 if(u.hostname==="connect.squareup.com"){sq.push(r.method+" "+u.pathname);const p=u.pathname;
  if(p==="/v2/orders/search")return J({orders:Object.values(orders).filter((o:any)=>o.state==="COMPLETED")});
  if(p==="/v2/payments")return J({payments:["P-A","P-BARE","P-SPLIT","P2-SPLIT","P-OPEN"].map(k=>pays[k])});
  if(p.startsWith("/v2/payments/")){const k=p.split("/")[3];return pays[k]?J({payment:pays[k]}):J({errors:["down"]},500)}
  if(p.startsWith("/v2/orders/"))return J({order:orders[p.split("/")[3]]});
  if(p==="/v2/catalog/batch-retrieve")return J({objects:[{type:"ITEM",id:"DTETOQNQWWGLM67S7OYO5CZH"}]});throw Error("sq "+p)}
 const t=u.pathname.replace("/rest/v1/","");const one=(r.headers.get("accept")||"").includes("pgrst.object");
 if(t.includes("clock_evidence")){if(t.startsWith("rpc/")){clock.push(body);return mode==="dbdown"?J({message:"boom"},500):J(true)}
  if(mode==="dbdown")return J({message:"boom"},500);return J(mode==="locked"?(one?{purchase_id:"x"}:[{purchase_id:"x"}]):(one?null:[]),200)}
 if(r.method!=="GET")log.push(r.method+" "+t,scrub(body));
 const R:any={customer_profiles:{id:"CUST",account_state:"verified_matched"},square_customer_links:{customer_id:"CUST",square_customer_id:"SQC",is_active:true,is_historical_alias:false},square_product_mappings:{product_id:"PID",square_item_library_token:"DTETOQNQWWGLM67S7OYO5CZH"},pj_products:{id:"PID",cns_slug:"sucklebusters-bamm-14oz"},purchase_import_runs:r.method==="GET"?null:{id:"RUN"}};
 if(t==="rpc/record_square_purchase")return J({result:"inserted",purchase_id:"PUR-"+body.p_order.square_order_id});
 const v=R[t];return J(one?(v??null):(v?[v]:[]),r.method==="POST"?201:200)}) as any;
let H:any;(Deno as any).serve=(h:any)=>{H=h;return{}};
const ce=console.error;let errs=0;console.error=(...a:any[])=>{errs++};
await import(`./${ver}/supabase/functions/${fn}/index.ts`);
const call=async(b:any)=>{const r=await H(new Request("https://"+HOST+"/functions/v1/x",{method:"POST",headers:{Authorization:"Bearer svc",apikey:"svc"},body:JSON.stringify(b)}));return[r.status,await r.json()]};
const out:any[]=[];
if(fn.includes("history"))out.push(await call({customer_id:"CUST"}));else for(const b of[{square_payment_id:"P-OPEN"},{square_order_id:"A"},{square_order_id:"PAYDOWN"},{square_order_id:"CASH"}])out.push(await call(b));
console.log(JSON.stringify({out,log,clock,sq,errs}));Deno.exit(0);
