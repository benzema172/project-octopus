'use client';
import {createContext} from 'react';
export const DraftFormContext=createContext<(form:HTMLFormElement)=>void>(()=>{});
export const DraftExitContext=createContext<()=>boolean>(()=>true);
