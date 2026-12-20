import http from "node:http";
import crypto from "node:crypto";
import { WebSocketServer } from "ws";

const PORT=Number(process.env.PORT||10000);
const TOKEN=process.env.RAVION_CONNECTOR_TOKEN;
if(!TOKEN) throw new Error("RAVION_CONNECTOR_TOKEN is required");
const toolsByName=new Map();
let editor=null,editorReady=false;
const pending=new Map();
const json=(res,status,data)=>{res.writeHead(status,{"content-type":"application/json","cache-control":"no-store","access-control-allow-origin":"*"});res.end(JSON.stringify(data));};
const unauthorized=res=>json(res,401,{error:"Unauthorized"});
const server=http.createServer(async(req,res)=>{
 if(req.method==="OPTIONS"){res.writeHead(204,{"access-control-allow-origin":"*","access-control-allow-headers":"authorization,content-type","access-control-allow-methods":"POST,GET,OPTIONS"});return res.end();}
 const url=new URL(req.url,"http://localhost");
 if(url.pathname==="/healthz")return json(res,200,{ok:true,service:"RAVION STUDIO Connector",editorConnected:!!editorReady,tools:toolsByName.size});
 if(url.pathname==="/status"){if(req.headers.authorization!=="Bearer "+TOKEN)return unauthorized(res);return json(res,200,{ok:true,editorConnected:!!editorReady,tools:[...toolsByName.keys()]});}
 if(url.pathname!=="/mcp"||req.method!=="POST")return json(res,404,{error:"Not found"});
 if(req.headers.authorization!=="Bearer "+TOKEN)return unauthorized(res);
 let body;try{let raw="";for await(const chunk of req)raw+=chunk;body=JSON.parse(raw||"{}");}catch{return json(res,400,{error:"Invalid JSON"});}
 const {jsonrpc="2.0",id,method,params={}}=body;
 if(method==="notifications/initialized"||method==="notifications/cancelled"){res.writeHead(202);return res.end();}
 if(method==="initialize")return json(res,200,{jsonrpc,id,result:{protocolVersion:params.protocolVersion||"2025-03-26",capabilities:{tools:{listChanged:true}},serverInfo:{name:"RAVION STUDIO Plugin",version:"1.0.0"}}});
 if(method==="ping")return json(res,200,{jsonrpc,id,result:{}});
 if(method==="tools/list")return json(res,200,{jsonrpc,id,result:{tools:[{name:"ravion_editor_status",description:"Check whether the RAVION browser editor is connected and ready.",inputSchema:{type:"object",properties:{},additionalProperties:false},annotations:{readOnlyHint:true}},...toolsByName.values()]}});
 if(method==="tools/call"){
  const name=params.name,args=params.arguments||{};
  if(name==="ravion_editor_status")return json(res,200,{jsonrpc,id,result:{content:[{type:"text",text:JSON.stringify({connected:!!editorReady,availableTools:toolsByName.size})}],structuredContent:{connected:!!editorReady,availableTools:toolsByName.size}}});
  if(!editorReady||!editor)return json(res,200,{jsonrpc,id,result:{isError:true,content:[{type:"text",text:"RAVION editor is not connected. Open the RAVION website and connect it in the Agent panel."}]}});
  if(!toolsByName.has(name))return json(res,200,{jsonrpc,id,error:{code:-32602,message:"Unknown RAVION tool"}});
  const callId=crypto.randomUUID();
  const timer=setTimeout(()=>{pending.delete(callId);},25000);
  pending.set(callId,{res,id,jsonrpc,timer});
  editor.send(JSON.stringify({type:"tool_call",id:callId,name,args}));
  return;
 }
 return json(res,200,{jsonrpc,id,error:{code:-32601,message:"Method not found"}});
});
const wss=new WebSocketServer({noServer:true});
server.on("upgrade",(req,socket,head)=>{
 if(new URL(req.url,"http://localhost").pathname!=="/bridge"){socket.destroy();return;}
 wss.handleUpgrade(req,socket,head,ws=>wss.emit("connection",ws,req));
});
wss.on("connection",ws=>{
 let authenticated=false;
 ws.on("message",raw=>{
  let msg;try{msg=JSON.parse(raw.toString())}catch{return;}
  if(!authenticated){if(msg.type!=="auth"||msg.token!==TOKEN){ws.close(1008,"Unauthorized");return;}authenticated=true;if(editor&&editor!==ws)editor.close(4001,"Replaced by new editor session");editor=ws;editorReady=true;ws.send(JSON.stringify({type:"connected"}));return;}
  if(msg.type==="register_tools"&&Array.isArray(msg.tools)){
   toolsByName.clear();
   for(const tool of msg.tools){if(typeof tool.name==="string"&&/^[a-zA-Z0-9_]{1,80}$/.test(tool.name)&&tool.inputSchema&&typeof tool.description==="string")toolsByName.set(tool.name,{name:tool.name,description:tool.description,inputSchema:tool.inputSchema,annotations:tool.annotations||{}});}
   return;
  }
  if(msg.type==="tool_result"&&typeof msg.id==="string"){
   const item=pending.get(msg.id);if(!item)return;clearTimeout(item.timer);pending.delete(msg.id);
   const payload=msg.error?{isError:true,content:[{type:"text",text:String(msg.error)}]}:{content:[{type:"text",text:JSON.stringify(msg.result??{})}],structuredContent:msg.result??{}};
   json(item.res,200,{jsonrpc:item.jsonrpc,id:item.id,result:payload});
  }
 });
 ws.on("close",()=>{if(editor===ws){editor=null;editorReady=false;toolsByName.clear();}});
});
server.listen(PORT,"0.0.0.0",()=>console.log("RAVION connector listening on "+PORT));
