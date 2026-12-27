"""Create independent DEV-only staging tree; never edits or builds existing APK wrapper."""
import argparse, json, shutil, pathlib, xml.etree.ElementTree as ET
from PIL import Image
HERE=pathlib.Path(__file__).resolve().parent
WRAPPER=HERE.parent
APP_ID='1:1036808734475:android:9a87131f06a8745d93840e'
PACKAGE='com.qlct.app.dev'
PROJECT='hnl-qltc-dev'
NS='http://schemas.android.com/apk/res/android'
A='{'+NS+'}'
def replace_once(text,old,new):
    if text.count(old)!=1:raise ValueError('Wrapper API changed: '+old)
    return text.replace(old,new)
def validate_config(path):
    data=json.loads(path.read_text(encoding='utf-8'))
    info=data.get('project_info',{})
    if info.get('project_id')!=PROJECT or str(info.get('project_number'))!='1036808734475':raise ValueError('Not the exact DEV Firebase project')
    clients=data.get('client',[])
    if len(clients)!=1:raise ValueError('Require DEV-only Android configuration')
    client=clients[0]['client_info']
    if client.get('mobilesdk_app_id')!=APP_ID or client.get('android_client_info',{}).get('package_name')!=PACKAGE:raise ValueError('Not the registered DEV app')
def stage(config):
    validate_config(config)
    out=HERE/'generated'
    if out.exists():shutil.rmtree(out)
    out.mkdir()
    shutil.copytree(WRAPPER/'src',out/'java')
    shutil.copytree(WRAPPER/'res',out/'res')
    target=out/'java/com/qlct/app'
    for path in (HERE/'src/com/qlct/app').glob('*.java'):shutil.copy(path,target)
    shutil.copy(WRAPPER/'push-test/com/qlct/app/PushNotice.java',target)
    activity=target/'MainActivity.java'
    s=activity.read_text(encoding='utf-8')
    s=replace_once(s,'    private WebView webView;','    private DevPushBridge devPush;\n    private WebView webView;')
    s=replace_once(s,'        configureWebView(webView);','        configureWebView(webView);\n        devPush = new DevPushBridge(this, webView);\n        devPush.intent(getIntent());')
    s=replace_once(s,'    private void installAndroid15SystemBarInsets','    @Override protected void onNewIntent(Intent intent) {\n        super.onNewIntent(intent); setIntent(intent); if (devPush != null) devPush.intent(intent);\n    }\n\n    private void installAndroid15SystemBarInsets')
    activity.write_text(s,encoding='utf-8')
    picker=target/'PickerCacheProvider.java'
    picker.write_text(replace_once(picker.read_text(encoding='utf-8'),'"com.qlct.app.picker"','"com.qlct.app.dev.picker"'),encoding='utf-8')
    ET.register_namespace('android',NS)
    tree=ET.parse(WRAPPER/'AndroidManifest.xml')
    root=tree.getroot(); root.attrib.pop('package',None)
    root.insert(0,ET.Element('uses-permission',{A+'name':'android.permission.POST_NOTIFICATIONS'}))
    app=root.find('application');app.set(A+'label','HNL QLTC DEV Push TEST')
    app.find('provider').set(A+'authorities','com.qlct.app.dev.picker')
    for name in ('firebase_messaging_auto_init_enabled','firebase_analytics_collection_enabled','firebase_messaging_notification_delegation_enabled'):
        ET.SubElement(app,'meta-data',{A+'name':name,A+'value':'false'})
    service=ET.SubElement(app,'service',{A+'name':'com.qlct.app.DevPushService',A+'exported':'false'})
    f=ET.SubElement(service,'intent-filter');ET.SubElement(f,'action',{A+'name':'com.google.firebase.MESSAGING_EVENT'})
    tree.write(out/'AndroidManifest.xml',encoding='utf-8',xml_declaration=True)
    strings=out/'res/values/strings.xml'
    strings.write_text(replace_once(strings.read_text(encoding='utf-8'),'https://hnlqltc.web.app/?app=android','https://hnl-qltc-dev.web.app/?app=android'),encoding='utf-8')
    # Match the wrapper's density-aware splash canvas ratios. Existing wrapper untouched.
    source=Image.open(WRAPPER/'assets/HNL-QLTC-SPLASH-SOURCE.png').convert('RGBA')
    for density,canvas,logo,system in [('mdpi',288,172,104),('hdpi',432,258,156),('xhdpi',576,344,208),('xxhdpi',864,516,312),('xxxhdpi',1152,688,416)]:
        directory=out/'res'/('drawable-'+density);directory.mkdir(exist_ok=True)
        for name,size in [('hnl_splash_logo.png',logo),('hnl_system_splash_logo.png',system)]:
            img=Image.new('RGBA',(canvas,canvas));img.alpha_composite(source.resize((size,size),Image.Resampling.LANCZOS),((canvas-size)//2,(canvas-size)//2));img.save(directory/name)
    (out/'res/drawable/hnl_push_small.xml').write_text('<vector xmlns:android="'+NS+'" android:width="24dp" android:height="24dp" android:viewportWidth="24" android:viewportHeight="24"><path android:fillColor="#FFFFFF" android:pathData="M12,2A6,6 0,0 0,6 8L6,16L3,19L21,19L18,16L18,8A6,6 0,0 0,12 2M10,21L14,21A2,2 0,0 1,10 21"/></vector>',encoding='utf-8')
    # Never package an unresolved or PROD dist. DEV push candidate uses a read-only
    # offline notice; the ordinary APK path retains its existing offline bundle.
    assets=out/'assets/www';assets.mkdir(parents=True)
    (assets/'index.html').write_text('<!doctype html><html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>HNL QLTC DEV Push TEST</title><style>body{font:16px system-ui;margin:36px;color:#122c47}a{color:#005aa8}</style><h2>HNL QLTC DEV Push TEST</h2><p>Không thể mở máy chủ DEV. Bản thử thông báo này chưa có chế độ làm việc ngoại tuyến.</p><p><a href="https://hnl-qltc-dev.web.app/?app=android">Thử lại</a></p></html>',encoding='utf-8')
    shutil.copyfile(config,HERE/'app/google-services.json')
    print('Prepared independent registered DEV APK stage; no build or send performed.')
if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('config',type=pathlib.Path)
    stage(parser.parse_args().config)
