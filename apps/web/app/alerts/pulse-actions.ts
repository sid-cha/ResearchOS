"use server";
import {headers} from "next/headers";
import {redirect} from "next/navigation";
import {currentIdentity} from "@/services/current-identity";
import {openPrivateResearch} from "@/services/private-research";
export async function changePulseAlert(form:FormData){
 const action=form.get("action"),id=form.get("id"),source=form.get("source"),kind=form.get("kind"),channel=form.get("channel");
 const done=(result:string):never=>redirect("/alerts?"+new URLSearchParams({pulse:result}));
 if((await headers()).get("sec-fetch-site")==="cross-site")return done("forbidden");
 if(typeof action!=="string"||!["create","disable","acknowledge"].includes(action))return done("invalid");
 let body:Record<string,unknown>;
 if(action==="create"){
  if(typeof source!=="string"||!["ALL","USGS","NASA_EONET","FAA_NAS_STATUS"].includes(source)||typeof kind!=="string"||!["ANY","FIRST_CAPTURE","REVISION"].includes(kind)||typeof channel!=="string"||!["inbox","email","push"].includes(channel))return done("invalid");
  body={action,source,kind,channel};
 }else{
  if(typeof id!=="string"||!/^[a-f0-9-]{36}$/.test(id))return done("invalid");
  body={action,id};
 }
 const access=await openPrivateResearch(await currentIdentity(),"pulse-alerts",true);
 if(access.status!=="ok")return done(access.status);
 const result=await access.request(new URLSearchParams(),body);
 return done(result.status);
}
