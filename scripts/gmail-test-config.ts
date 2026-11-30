export function validateTestTarget(config:Record<string,string>,originalUrl:string) {
 const required=['GMAIL_TEST_URL','GMAIL_TEST_EXPECTED_PROJECT_REF','GMAIL_TEST_PUBLISHABLE_KEY','GMAIL_TEST_SECRET_KEY','GMAIL_TEST_USER_A_EMAIL','GMAIL_TEST_USER_A_PASSWORD','GMAIL_TEST_USER_B_EMAIL','GMAIL_TEST_USER_B_PASSWORD'];
 for(const name of required)if(!config[name]||/replace/i.test(config[name]))throw new Error('CONFIGURATION_INCOMPLETE');
 const target=new URL(config.GMAIL_TEST_URL),original=new URL(originalUrl);
 if(target.protocol!=='https:'||target.username||target.password||target.search||target.hash||target.pathname!=='/')throw new Error('INVALID_TEST_URL');
 if(!/^[a-z0-9]+\.supabase\.co$/.test(target.hostname))throw new Error('INVALID_TEST_HOST');
 if(target.hostname===original.hostname)throw new Error('ORIGINAL_PROJECT_FORBIDDEN');
 if(target.hostname!==`${config.GMAIL_TEST_EXPECTED_PROJECT_REF}.supabase.co`)throw new Error('PROJECT_REF_MISMATCH');
 if(!config.GMAIL_TEST_PUBLISHABLE_KEY.startsWith('sb_publishable_')||!config.GMAIL_TEST_SECRET_KEY.startsWith('sb_secret_'))throw new Error('INVALID_KEY_TYPE');
 if(config.GMAIL_TEST_USER_A_EMAIL.toLowerCase()===config.GMAIL_TEST_USER_B_EMAIL.toLowerCase())throw new Error('DISTINCT_USERS_REQUIRED');
 return target.origin;
}
