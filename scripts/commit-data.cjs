'use strict';
const {execFileSync}=require('node:child_process');
const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim();
async function main(){
 git('add','--','source/data');
 if(!git('diff','--cached','--name-only')){console.log('Sem alteracoes.');return;}
 const actor=process.env.GITHUB_ACTOR;if(!actor||!/^[A-Za-z0-9-]+$/.test(actor))throw Error('Ator GitHub invalido.');
 const response=await fetch('https://api.github.com/users/'+encodeURIComponent(actor),{headers:{'User-Agent':'brawl-draft-data-updater'},signal:AbortSignal.timeout(15000)});
 if(!response.ok)throw Error('Nao foi possivel identificar o autor da automacao.');
 const user=await response.json();if(!Number.isInteger(user.id)||user.login.toLowerCase()!==actor.toLowerCase())throw Error('Autor nao confirmado.');
 // Usa a identidade noreply do usuario que iniciou/possui o agendamento,
 // para a integracao Vercel reconhecer o autor do commit.
 git('config','user.name',actor);git('config','user.email',user.id+'+'+user.login+'@users.noreply.github.com');
 git('commit','-m','Atualizar snapshot Planet e Sles');git('push');console.log('Base enviada; a integracao Git da Vercel pode publicar a nova versao.');
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
