import { androidUiAssets } from './androidUiFixture.mjs';

// Exercise the real provider, idle timer, local session parsing and screens.
// No remote SDK, real email, device prompt or persistent storage in this bundle.
const entry = `
  import {AuthProvider,useAuth} from './src/auth/AuthProvider';
  import {SESSION_TIMEOUT_MS} from './src/auth/policy';
  const lab = window.lab;
  const initial=window.initial??'login';
  const signed=['quick','verify','expired','ready','locked'].includes(initial);
  lab.confirmed=false;
  lab.mail=initial==='verify';
  lab.hardware=initial==='quick'||!!window.offer;
  lab.diskError=initial==='locked';
  lab.problem=window.problem??'';
  lab.calls=[];
  lab.step=async (name)=>{
    lab.calls.push(name);
    if(lab.waitFor===name){
      lab.waitFor=null;
      await new Promise(resolve=>{lab.finish=resolve});
    }
    if(window.delayMs)await new Promise(r=>setTimeout(r,window.delayMs));
  };
  lab.signed=signed;
  lab.verified=initial!=='verify';
  lab.session=(signed||window.storedOnly)?JSON.stringify({
    uid:user.uid,startedAtMs:Date.now()-SESSION_TIMEOUT_MS,
    lastActivityMs:Date.now()-(initial==='expired'?SESSION_TIMEOUT_MS+1000:0),
    biometricEnabled:initial==='quick',biometricPromptDismissed:initial==='quick'
  }):null;
  function Screens(){
    window.auth=useAuth();
    return <AuthFlow/>;
  }
  root.render(<AuthProvider><Screens/></AuthProvider>);
`;

const accountService = `
  export function authErrorCode(e){return e?.code??'auth/unknown'}
  const failure=code=>{throw Object.assign(Error('Simulated account service'),{code})};
  export function createFirebaseAuthClient(){
    const lab=window.lab;
    const snapshot=()=>lab.signed?{uid:'test',email:'review@example.invalid',emailVerified:lab.verified}:null;
    let notify=()=>{};
    const connect=async name=>{
      await lab.step(name);
      if(lab.problem==='offline')failure('auth/network-request-failed');
      if(lab.problem==='limited')failure('auth/too-many-requests');
    };
    return {
      watch(fn){notify=fn;fn(snapshot());return ()=>{notify=()=>{}}},
      setLanguage(lang){if(window.data.settingsByUid.test)window.data.settingsByUid.test.language=lang},
      async login(){
        await connect('login');
        if(lab.problem==='invalid')failure('auth/invalid-credential');
        lab.signed=true; lab.verified=lab.problem!=='unverified';
        lab.mail=!lab.verified;
        notify(snapshot());return snapshot();
      },
      async register(){
        await connect('register');
        if(lab.problem==='existing')failure('auth/email-already-in-use');
        lab.signed=true;lab.verified=false;lab.confirmed=false;
        lab.mail=lab.problem!=='unsent';
        notify(snapshot());return {account:snapshot(),verificationSent:lab.mail};
      },
      async sendPasswordReset(){
        await connect('reset');
        if(lab.problem==='unknown')failure('auth/user-not-found');
      },
      async sendVerification(){await connect('resend');lab.mail=true},
      async reloadAccount(){
        await connect('verify');
        lab.verified=lab.mail&&!!lab.confirmed;
        return snapshot();
      },
      async logout(){lab.signed=false;lab.confirmed=false;notify(null)},
    };
  }
`;

const storage = `
  export const getItemAsync=async ()=>window.lab.session;
  export const setItemAsync=async (_key,value)=>{
    if(window.lab.waitFor==='save')await window.lab.step('save');
    if(window.lab.failSession)throw Error('Simulated device storage error');
    window.lab.session=value;
  };
  export const deleteItemAsync=async ()=>{window.lab.session=null};
`;

const device = `
  export const hasHardwareAsync=async()=>window.lab.hardware;
  export const isEnrolledAsync=hasHardwareAsync;
  export async function authenticateAsync(){
    const lab=window.lab;
    await lab.step('prompt');
    if(window.interactivePrompt){
      return new Promise(resolve=>{
        lab.deviceAnswer=success=>{delete lab.deviceAnswer;resolve({success})};
        window.dispatchEvent(new Event('device-prompt'));
      });
    }
    return {success:lab.problem!=='cancel'};
  }
`;

export async function androidAccessAssets() {
  return androidUiAssets({
    entry,
    overrides: {
      '../../auth/AuthProvider': "export {useAuth} from './src/auth/AuthProvider';",
      '../clinic/vault': "export {audit,updateVault} from '../../clinic/vault';",
      './runtimeConfig':
        "export const firebaseConfigFromBundle=()=>window.initial==='unconfigured'?null:{};",
      './firebaseClient': accountService,
      'expo-local-authentication': device,
      'expo-secure-store': storage,
      '@react-native-async-storage/async-storage':
        'export default {getItem:async()=>window.lang,setItem:async()=>{}};',
    },
  });
}
