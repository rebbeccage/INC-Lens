#import <Cocoa/Cocoa.h>
#import <WebKit/WebKit.h>
@interface LensApp : NSObject <NSApplicationDelegate,WKNavigationDelegate,WKUIDelegate,WKDownloadDelegate>
@property(strong) NSWindow *window;
@property(strong) WKWebView *web;
@end
@implementation LensApp
-(void)openLens {
 NSURL *home=[NSURL URLWithString:@"https://rebbeccage.github.io/INC-PactLens/"];
 // Fetch the current entry page on launch while retaining cookies, drafts and cached document assets.
 [self.web loadRequest:[NSURLRequest requestWithURL:home cachePolicy:NSURLRequestReloadIgnoringLocalCacheData timeoutInterval:45]];
}
-(void)refreshPage:(id)sender {
 if(self.web.URL) [self.web reloadFromOrigin];
 else [self openLens];
}
-(void)applicationDidFinishLaunching:(NSNotification *)n {
 NSMenu *bar=[NSMenu new];NSApp.mainMenu=bar;
 NSMenuItem *appItem=[bar addItemWithTitle:@"INC Lens" action:nil keyEquivalent:@""];
 appItem.submenu=[NSMenu new];
 [appItem.submenu addItemWithTitle:@"关于 INC Lens" action:@selector(orderFrontStandardAboutPanel:) keyEquivalent:@""];
 NSMenuItem *refresh=[appItem.submenu addItemWithTitle:@"重新载入当前页面" action:@selector(refreshPage:) keyEquivalent:@"r"];
 refresh.target=self;
 [appItem.submenu addItem:[NSMenuItem separatorItem]];
 [appItem.submenu addItemWithTitle:@"退出 INC Lens" action:@selector(terminate:) keyEquivalent:@"q"];
 NSMenuItem *edit=[bar addItemWithTitle:@"编辑" action:nil keyEquivalent:@""];edit.submenu=[NSMenu new];
 [edit.submenu addItemWithTitle:@"撤销" action:@selector(undo:) keyEquivalent:@"z"];
 [edit.submenu addItemWithTitle:@"剪切" action:@selector(cut:) keyEquivalent:@"x"];
 [edit.submenu addItemWithTitle:@"复制" action:@selector(copy:) keyEquivalent:@"c"];
 [edit.submenu addItemWithTitle:@"粘贴" action:@selector(paste:) keyEquivalent:@"v"];
 [edit.submenu addItemWithTitle:@"全选" action:@selector(selectAll:) keyEquivalent:@"a"];
 self.window=[[NSWindow alloc] initWithContentRect:NSMakeRect(0,0,1120,760) styleMask:NSWindowStyleMaskTitled|NSWindowStyleMaskClosable|NSWindowStyleMaskResizable|NSWindowStyleMaskMiniaturizable backing:NSBackingStoreBuffered defer:NO];
 self.window.title=@"INC Lens";self.web=[[WKWebView alloc]initWithFrame:NSZeroRect];self.web.navigationDelegate=self;self.web.UIDelegate=self;self.window.contentView=self.web;
 [self.window center];[self.window makeKeyAndOrderFront:nil];[NSApp activateIgnoringOtherApps:YES];
 [self openLens];
}
-(BOOL)applicationShouldTerminateAfterLastWindowClosed:(NSApplication *)sender{return YES;}
-(void)webView:(WKWebView *)web decidePolicyForNavigationAction:(WKNavigationAction *)a decisionHandler:(void (^)(WKNavigationActionPolicy))decide{
 NSURL *url=a.request.URL;
 if(a.shouldPerformDownload){decide(WKNavigationActionPolicyDownload);return;}
 if([url.scheme isEqualToString:@"https"]&&(!a.targetFrame||![url.host isEqualToString:@"rebbeccage.github.io"])){[[NSWorkspace sharedWorkspace] openURL:url];decide(WKNavigationActionPolicyCancel);return;}
 decide(WKNavigationActionPolicyAllow);
}
-(void)webView:(WKWebView *)web navigationAction:(WKNavigationAction *)action didBecomeDownload:(WKDownload *)download{download.delegate=self;}
-(void)download:(WKDownload *)download decideDestinationUsingResponse:(NSURLResponse *)response suggestedFilename:(NSString *)file completionHandler:(void (^)(NSURL *))finish{
 NSSavePanel *p=[NSSavePanel savePanel];p.nameFieldStringValue=file.lastPathComponent;[p beginSheetModalForWindow:self.window completionHandler:^(NSModalResponse r){finish(r==NSModalResponseOK?p.URL:nil);}];
}
-(void)webView:(WKWebView *)web didFailProvisionalNavigation:(WKNavigation *)nav withError:(NSError *)err{
 if(err.code==NSURLErrorCancelled)return;
 NSAlert *a=[NSAlert new];a.messageText=@"无法载入 INC Lens";a.informativeText=err.localizedDescription;[a addButtonWithTitle:@"重试"];[a addButtonWithTitle:@"关闭"];[a beginSheetModalForWindow:self.window completionHandler:^(NSModalResponse r){if(r==NSAlertFirstButtonReturn)[self openLens];}];
}
@end
int main(void){@autoreleasepool{NSApplication *app=NSApplication.sharedApplication;[app setActivationPolicy:NSApplicationActivationPolicyRegular];LensApp *delegate=[LensApp new];app.delegate=delegate;[app run];}return 0;}
