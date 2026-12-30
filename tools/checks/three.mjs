export const THREE=await import('three').catch(err=>{
  if(err.code!=='ERR_MODULE_NOT_FOUND') throw err;
  console.error('3D checks require three. Run npm install --include=optional in Nomad-Tools.');
  process.exit(1);
});
