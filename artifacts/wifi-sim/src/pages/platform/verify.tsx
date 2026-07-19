import { useEffect, useState } from "react";
import { Link } from "wouter";
import AnimatedBackground from "@/components/AnimatedBackground";
import { AuthService, ProfileService } from "@/services/platform";
import { ErrorText, button } from "./shared";
import { useAuth } from "@/auth/AuthProvider";

export default function VerifyPage(){const {refresh}=useAuth();const [error,setError]=useState<unknown>();const [done,setDone]=useState(false);useEffect(()=>{const params=new URLSearchParams(location.search);const token=params.get("token");if(!token){setError(new Error("The verification token is missing."));return;}const action=params.get("mode")==="email-change"?ProfileService.confirmEmailChange(token):AuthService.confirmVerification(token);void action.then(async()=>{setDone(true);await refresh();}).catch(setError);},[refresh]);return <div className="relative flex min-h-[100dvh] items-center justify-center p-4"><AnimatedBackground/><div className="relative z-10 max-w-md rounded-xl border border-border bg-card/85 p-8 text-center backdrop-blur-xl"><h1 className="text-xl font-bold text-white">{done?"Email confirmed":"Confirming your email…"}</h1><div className="mt-5"><ErrorText error={error}/></div>{done&&<Link className={`${button} mt-5`} href="/">Continue to Spark Squad</Link>}</div></div>}
