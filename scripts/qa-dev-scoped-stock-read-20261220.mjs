import {createPublicKey, publicEncrypt, randomBytes, createCipheriv, constants} from 'node:crypto';
const recipient = "-----BEGIN PUBLIC KEY-----\nMIIBojANBgkqhkiG9w0BAQEFAAOCAY8AMIIBigKCAYEAyRCqsLN7/fr5tA6TyXHS\nZ451SXg6HAAr7vNziILOG6j46kUQsXrE347K5LWcSb4AeA2uaMgUIR8hiiRx89TQ\nyxyB2xiE4OQbBbOwR062kSdum+UJc8+YOjrXK1ZUxPFtyBU3BBImwI3kkmFpl5Rh\njMcgDWzuQE0y73v3sqI6mu90gxOfqZajhsy8DqyTshNL8/NW7wO4FoPkxxsh0jaD\ngKhZ0vlbVjYEWTxrKv4LzwRVeMHHTK1FcP1r/g9Ed+20GzULlRDqmruRV/239VUv\ntCUR1PlJK63sMgGGMDgJzEaQ/CjXeOkgTHFfeyYaPQu9/XpeQwQerALy3mEPa4w7\nEVS/q+OGxkkwIdV4K+FbPhsZZU2WaYjhNlVTyIOyn4LyZGLiwbM0AWnjnPptbHRr\nUHOCTcR6jnsCUm7ZUKOn99a8aoJnD7lj90qYflh56kc7SjIGJqnNtXFSb6bBsdA2\nNpLUQ3BisePujJAPe1Li8ZEWT372gwdGAvu6mz96qSA/AgMBAAE=\n-----END PUBLIC KEY-----\n";
function seal(payload, publicKey) {
  const key=randomBytes(32),iv=randomBytes(12);
  const c=createCipheriv('aes-256-gcm',key,iv);
  const data=Buffer.concat([c.update(JSON.stringify(payload),'utf8'),c.final()]);
  return Buffer.from(JSON.stringify({v:1,key:publicEncrypt({key:publicKey,padding:constants.RSA_PKCS1_OAEP_PADDING,oaepHash:'sha256'},key).toString('base64'),iv:iv.toString('base64'),tag:c.getAuthTag().toString('base64'),data:data.toString('base64')})).toString('base64');
}
try {
 if (process.env.GITHUB_REF !== 'refs/heads/qa/dev-scoped-stock-read-20261220' || process.env.GITHUB_REPOSITORY !== 'lengochieu1211-sudo/hnl-qltc') throw Error('WRONG_REF');
 const sa=JSON.parse(process.env.FIREBASE_DEV_SA || '{}');
 if(sa.project_id!=='hnl-qltc-dev'||sa.type!=='service_account'||typeof sa.private_key!=='string') throw Error('WRONG_DEV_CREDENTIAL');
 const publicPem=createPublicKey(sa.private_key).export({type:'spki',format:'pem'});
 console.log('SEALED_AUDIT_KEY='+seal({purpose:'DEV-only source verification',publicKey:publicPem},recipient));
} catch { console.error('SEALED_KEY_SETUP_FAILED (redacted)');process.exitCode=1; }
