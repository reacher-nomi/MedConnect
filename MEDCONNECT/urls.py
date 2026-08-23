"""
URL configuration for MEDCONNECT project.

The `urlpatterns` list routes URLs to views. For more information please see:
    https://docs.djangoproject.com/en/5.2/topics/http/urls/
Examples:
Function views
    1. Add an import:  from my_app import views
    2. Add a URL to urlpatterns:  path('', views.home, name='home')
Class-based views
    1. Add an import:  from other_app.views import Home
    2. Add a URL to urlpatterns:  path('', Home.as_view(), name='home')
Including another URLconf
    1. Import the include() function: from django.urls import include, path
    2. Add a URL to urlpatterns:  path('blog/', include('blog.urls'))
"""

from django.contrib import admin
from django.urls import include, path

from medconnect_app.api_views import api_serve_media

urlpatterns = [
    path("admin/", admin.site.urls),
    # Every uploaded file goes through this view so ownership can be checked
    # before any bytes are served — see api_serve_media. This applies in both
    # development and production so the access-control path is always
    # exercised, not just assumed to work once nginx is in front of it.
    path("media/<path:path>", api_serve_media, name="serve-media"),
    path("", include("medconnect_app.urls")),
]
